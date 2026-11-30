import { useEffect, useRef, useState } from "react";
import type { ImageDescriptionInput } from "../core/alt-text";
import {
  describeOnDeviceFirst,
  grantCloudConsent,
  type DevicePreparation,
} from "../core/hybrid-routing";
import { cropVisibleImage } from "../core/image-crop";
import {
  pageContextSchema,
  readingProfileSchema,
  type ExtensionRequest,
  type ExtensionResponse,
  type ImageAuditItem,
  type MediaAuditItem,
  type PageContext,
  type ReadingProfile,
} from "../core/messages";
import {
  getEnglishVoices,
  speakEnglish,
  stopSpeaking,
  type VoiceOption,
} from "../core/tts";
import {
  describeImageInCloud,
  describeImageOnDevice,
  getOnDeviceAvailability,
  prepareOnDeviceImageModel,
  runTextProbe,
  type InferencePreference,
  type OnDeviceAvailability,
} from "../firebase/ai";
import { normalizeAIServiceError } from "../firebase/errors";
import type {
  DeclinedImages,
  DescriptionEntries,
  RoutingActivity,
  RowErrors,
} from "./types";

type ImageOutcome = "described" | "needs-consent";

export type DeviceStatus = OnDeviceAvailability | "checking";

/** Images described per click of the main button, to bound on-device time. */
export const describeBatchSize = 5;

// Chrome allows two captureVisibleTab calls per second.
const captureSpacingMs = 600;

export const imageNumber = (item: Pick<ImageAuditItem, "id">): number =>
  Number(item.id.replace("image-", ""));

/** Missing images that are rendered on the page and have no draft or decision yet. */
export const describableImages = (
  page: PageContext,
  descriptions: DescriptionEntries,
  declined: DeclinedImages,
): ImageAuditItem[] =>
  page.imageAudit.items.filter(
    (item) =>
      item.state === "missing" &&
      !descriptions[item.id] &&
      !declined[item.id] &&
      item.rect.width >= 1 &&
      item.rect.height >= 1,
  );

const errorText = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const sendExtensionRequest = async (
  request: ExtensionRequest,
): Promise<ExtensionResponse> => chrome.runtime.sendMessage(request) as Promise<ExtensionResponse>;

const getPageContextFromResponse = (response: ExtensionResponse): PageContext => {
  if (!response.ok) throw new Error(response.error);
  if (!("data" in response)) throw new Error("No page context returned.");

  const parsed = pageContextSchema.safeParse(response.data);
  if (!parsed.success) throw new Error("Clariway received an invalid page context.");
  return parsed.data;
};

const getActivePageContext = async (): Promise<PageContext> =>
  getPageContextFromResponse(
    await sendExtensionRequest({ type: "GET_ACTIVE_PAGE_CONTEXT" }),
  );

const captureVisibleTab = async (): Promise<string> => {
  const response = await sendExtensionRequest({ type: "CAPTURE_VISIBLE_TAB" });
  if (!response.ok) throw new Error(response.error);
  if (!("data" in response) || !("kind" in response.data) || response.data.kind !== "visible-tab-capture") {
    throw new Error("No visible-tab capture returned.");
  }
  return response.data.dataUrl;
};

const isVisible = (item: ImageAuditItem, viewport: PageContext["viewport"]): boolean => {
  const right = Math.min(viewport.width, item.rect.x + item.rect.width);
  const bottom = Math.min(viewport.height, item.rect.y + item.rect.height);
  return right - Math.max(0, item.rect.x) >= 16 && bottom - Math.max(0, item.rect.y) >= 16;
};

const toDescriptionInput = (
  page: PageContext,
  item: ImageAuditItem,
  imageDataUrl: string,
): ImageDescriptionInput => ({
  page: { title: page.title, description: page.description },
  image: {
    nearbyText: item.nearbyText,
    isInteractive: item.isInteractive,
    width: item.width,
    height: item.height,
  },
  imageDataUrl,
});

const summarizeBatch = (described: number, needsConsent: number, failed: number): string => {
  const parts = [`${described} described on this device`];
  if (needsConsent > 0) parts.push(`${needsConsent} waiting for your OK, nothing sent`);
  if (failed > 0) parts.push(`${failed} need attention, details are in their rows`);
  return `${parts.join("; ")}.`;
};

export function useClariwayPanel() {
  const [context, setContext] = useState<PageContext | null>(null);
  const [status, setStatus] = useState("Ready to scan this page.");
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus>("checking");
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [voiceName, setVoiceName] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isProbing, setIsProbing] = useState(false);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isUndoingAll, setIsUndoingAll] = useState(false);
  const [busyImageId, setBusyImageId] = useState<string | null>(null);
  const [isBatching, setIsBatching] = useState(false);
  const [descriptions, setDescriptions] = useState<DescriptionEntries>({});
  const [declined, setDeclined] = useState<DeclinedImages>({});
  const [rowErrors, setRowErrors] = useState<RowErrors>({});
  const [focusTargetId, setFocusTargetId] = useState<string | null>(null);
  const [readingProfile, setReadingProfile] = useState<ReadingProfile>({
    textScale: 100,
    highContrast: false,
  });
  const [routingActivity, setRoutingActivity] = useState<RoutingActivity>({
    onDeviceResults: 0,
    approvedCloudSends: 0,
  });
  const lastCaptureAt = useRef(0);

  useEffect(() => {
    void getEnglishVoices()
      .then((availableVoices) => {
        setVoices(availableVoices);
        setVoiceName(availableVoices[0]?.voiceName ?? "");
      })
      .catch(() => setStatus("No English text-to-speech voice is available."));
  }, []);

  useEffect(() => {
    void getOnDeviceAvailability().then(setDeviceStatus);
  }, []);

  useEffect(() => {
    if (!focusTargetId) return;
    document.getElementById(focusTargetId)?.focus();
    setFocusTargetId(null);
  }, [focusTargetId]);

  const setRowError = (id: string, message: string) =>
    setRowErrors((current) => ({ ...current, [id]: message }));

  const clearRowError = (id: string) =>
    setRowErrors((current) => {
      if (!(id in current)) return current;
      const { [id]: _removed, ...rest } = current;
      return rest;
    });

  const clearDeclined = (id: string) =>
    setDeclined((current) => {
      if (!(id in current)) return current;
      const { [id]: _removed, ...rest } = current;
      return rest;
    });

  const onDownloadProgress = (progress: number) => {
    setDeviceStatus("downloading");
    setStatus(`Downloading Gemini Nano: ${Math.round(progress * 100)}%`);
  };

  const awaitDevice = async (
    preparation: Promise<DevicePreparation>,
  ): Promise<DevicePreparation> => {
    const device = await preparation;
    setDeviceStatus(device.deviceReady ? "available" : "unavailable");
    return device;
  };

  const inspectPage = async () => {
    setIsInspecting(true);
    setStatus("Scanning this page");
    try {
      const pageContext = await getActivePageContext();
      setContext(pageContext);
      setDescriptions({});
      setDeclined({});
      setRowErrors({});
      setRoutingActivity({ onDeviceResults: 0, approvedCloudSends: 0 });
      setFocusTargetId("audit-summary");
      setStatus(
        pageContext.imageAudit.missing === 0
          ? "Scan complete. Every checked image has a description."
          : `Scan complete. ${pageContext.imageAudit.missing} of ${pageContext.imageAudit.audited} images have no description.`,
      );
    } catch (error: unknown) {
      setContext(null);
      setStatus(errorText(error, "Unable to read this page."));
    } finally {
      setIsInspecting(false);
    }
  };

  /** Centers the image in the tab, then returns fresh page geometry for it. */
  const bringIntoView = async (
    target: ImageAuditItem,
    highlight: boolean,
  ): Promise<{ page: PageContext; item: ImageAuditItem }> => {
    const page = getPageContextFromResponse(
      await sendExtensionRequest({
        type: "FOCUS_IMAGE",
        imageId: target.id,
        expectedSource: target.source,
        highlight,
      }),
    );
    setContext(page);
    const item = page.imageAudit.items.find(
      (candidate) => candidate.id === target.id && candidate.source === target.source,
    );
    if (!item) throw new Error("The page changed. Scan it again.");
    return { page, item };
  };

  const captureImage = async (target: ImageAuditItem) => {
    const { page, item } = await bringIntoView(target, false);
    if (!isVisible(item, page.viewport)) {
      throw new Error("This image is not visible on the page, so it cannot be captured.");
    }
    const wait = captureSpacingMs - (Date.now() - lastCaptureAt.current);
    if (wait > 0) await sleep(wait);
    lastCaptureAt.current = Date.now();
    return { page, item, screenshot: await captureVisibleTab() };
  };

  const describeOnDevice = async (
    page: PageContext,
    item: ImageAuditItem,
    screenshot: string,
    device: DevicePreparation,
  ): Promise<ImageOutcome> => {
    const imageDataUrl = await cropVisibleImage(screenshot, item, page.viewport);
    const input = toDescriptionInput(page, item, imageDataUrl);
    const outcome = await describeOnDeviceFirst(device, () => describeImageOnDevice(input));

    setDescriptions((current) => ({
      ...current,
      [item.id]:
        outcome.kind === "described"
          ? { input, result: outcome.result, applied: false, cloudRequest: null }
          : {
              input,
              result: null,
              applied: false,
              cloudRequest: { reason: outcome.reason, detail: outcome.detail },
            },
    }));
    if (outcome.kind === "described") {
      setRoutingActivity((current) => ({
        ...current,
        onDeviceResults: current.onDeviceResults + 1,
      }));
    }
    return outcome.kind === "described" ? "described" : "needs-consent";
  };

  const describeOne = async (staleItem: ImageAuditItem) => {
    // Must start synchronously in the click handler for Chrome's user-activation requirement.
    const preparation = prepareOnDeviceImageModel(onDownloadProgress);
    const label = `Image ${imageNumber(staleItem)}`;
    setBusyImageId(staleItem.id);
    clearRowError(staleItem.id);
    clearDeclined(staleItem.id);
    setStatus(`${label}: bringing it into view`);

    try {
      const { page, item, screenshot } = await captureImage(staleItem);
      const device = await awaitDevice(preparation);
      if (device.deviceReady) setStatus(`${label}: describing on this device`);
      const outcome = await describeOnDevice(page, item, screenshot, device);
      setFocusTargetId(outcome === "described" ? `description-${item.id}` : `consent-${item.id}`);
      setStatus(
        outcome === "described"
          ? `${label}: draft ready on this device. Review it before applying.`
          : `${label}: on-device AI could not describe it. Nothing was sent.`,
      );
    } catch (error: unknown) {
      setRowError(staleItem.id, errorText(error, "Image description failed."));
      setStatus(`${label} could not be described. Details are in its row.`);
    } finally {
      setBusyImageId(null);
    }
  };

  const describeMissing = async () => {
    // Must start synchronously in the click handler for Chrome's user-activation requirement.
    const preparation = prepareOnDeviceImageModel(onDownloadProgress);
    setIsBatching(true);
    setStatus("Finding images without descriptions");

    try {
      const page = await getActivePageContext();
      setContext(page);
      const targets = describableImages(page, descriptions, declined).slice(0, describeBatchSize);
      if (targets.length === 0) {
        setStatus("Every image without a description already has a draft or a decision.");
        return;
      }

      let device = await awaitDevice(preparation);
      let described = 0;
      let needsConsent = 0;
      let failed = 0;
      let firstCardId: string | null = null;

      for (const [index, target] of targets.entries()) {
        const label = `Image ${imageNumber(target)}`;
        setBusyImageId(target.id);
        clearRowError(target.id);
        setStatus(
          device.deviceReady
            ? `On device: ${label} (${index + 1} of ${targets.length})`
            : `Preparing ${label} for your review (${index + 1} of ${targets.length})`,
        );
        try {
          const { page: fresh, item, screenshot } = await captureImage(target);
          const outcome = await describeOnDevice(fresh, item, screenshot, device);
          firstCardId ??= outcome === "described" ? `description-${item.id}` : `consent-${item.id}`;
          if (outcome === "described") described += 1;
          else {
            needsConsent += 1;
            if (device.deviceReady) {
              device = {
                deviceReady: false,
                error: new Error("Skipped after the previous on-device AI failure."),
              };
            }
          }
        } catch (error: unknown) {
          failed += 1;
          setRowError(target.id, errorText(error, "This image could not be captured."));
        }
      }

      if (firstCardId) setFocusTargetId(firstCardId);
      setStatus(summarizeBatch(described, needsConsent, failed));
    } catch (error: unknown) {
      setStatus(errorText(error, "Batch description failed."));
    } finally {
      setBusyImageId(null);
      setIsBatching(false);
    }
  };

  const showOnPage = async (target: ImageAuditItem) => {
    const label = `Image ${imageNumber(target)}`;
    clearRowError(target.id);
    try {
      const { item } = await bringIntoView(target, true);
      if (item.rect.width < 1 || item.rect.height < 1) {
        throw new Error("This image is hidden on the page, so there is nothing to show.");
      }
      setStatus(`${label} is outlined on the page.`);
    } catch (error: unknown) {
      setRowError(target.id, errorText(error, "Could not show this image."));
      setStatus(`${label} could not be shown. Details are in its row.`);
    }
  };

  const sendToCloud = async (item: ImageAuditItem) => {
    const entry = descriptions[item.id];
    if (!entry?.cloudRequest) return;

    const consent = grantCloudConsent(entry.input);
    setRoutingActivity((current) => ({
      ...current,
      approvedCloudSends: current.approvedCloudSends + 1,
    }));
    const label = `Image ${imageNumber(item)}`;
    setBusyImageId(item.id);
    clearRowError(item.id);
    setStatus(`${label}: sending the approved crop and page text to the cloud model`);

    try {
      const result = await describeImageInCloud(consent);
      setDescriptions((current) => {
        const latest = current[item.id];
        if (!latest) return current;
        return {
          ...current,
          [item.id]: { ...latest, result, applied: false, cloudRequest: null },
        };
      });
      setFocusTargetId(`description-${item.id}`);
      setStatus(`${label}: cloud draft ready. Review it before applying.`);
    } catch (error: unknown) {
      setRowError(item.id, normalizeAIServiceError(error).message);
      setStatus(`${label}: the cloud request failed. Details are in its row.`);
    } finally {
      setBusyImageId(null);
    }
  };

  const declineCloud = (item: ImageAuditItem) => {
    const entry = descriptions[item.id];
    if (!entry) return;

    // Without a local draft, drop the pending payload entirely; remember only the decision.
    setDescriptions((current) => {
      const { [item.id]: latest, ...rest } = current;
      if (!latest) return current;
      return latest.result
        ? { ...current, [item.id]: { ...latest, cloudRequest: null } }
        : rest;
    });
    if (!entry.result) setDeclined((current) => ({ ...current, [item.id]: true }));
    setFocusTargetId(entry.result ? `description-${item.id}` : `describe-${item.id}`);
    setStatus(`Image ${imageNumber(item)} kept on this device. Nothing was sent.`);
  };

  const requestCloudDescription = (item: ImageAuditItem) => {
    setDescriptions((current) => {
      const latest = current[item.id];
      if (!latest) return current;
      return {
        ...current,
        [item.id]: { ...latest, cloudRequest: { reason: "second-opinion", detail: "" } },
      };
    });
    setFocusTargetId(`consent-${item.id}`);
    setStatus(`Image ${imageNumber(item)}: review what would be sent before asking the cloud model.`);
  };

  const restoreAlt = async (item: ImageAuditItem): Promise<PageContext> =>
    getPageContextFromResponse(
      await sendExtensionRequest({
        type: "RESTORE_IMAGE_ALT",
        imageId: item.id,
        expectedSource: item.source,
      }),
    );

  const mutateAlt = async (item: ImageAuditItem, restore: boolean) => {
    const entry = descriptions[item.id];
    if (!entry?.result) return;
    const label = `Image ${imageNumber(item)}`;
    setBusyImageId(item.id);
    clearRowError(item.id);
    setStatus(restore ? `${label}: restoring the original markup` : `${label}: applying the draft to this page`);

    try {
      const page = restore
        ? await restoreAlt(item)
        : getPageContextFromResponse(
            await sendExtensionRequest({
              type: "APPLY_IMAGE_ALT",
              imageId: item.id,
              expectedSource: item.source,
              altText: entry.result.altText,
            }),
          );
      setContext(page);
      setDescriptions((current) => ({
        ...current,
        [item.id]: { ...current[item.id], applied: !restore },
      }));
      setStatus(restore ? `${label}: original alt text restored` : `${label}: draft applied to this page`);
    } catch (error: unknown) {
      setRowError(item.id, errorText(error, "Could not update this image."));
      setStatus(`${label} could not be updated. Details are in its row.`);
    } finally {
      setBusyImageId(null);
    }
  };

  const undoAll = async () => {
    const appliedIds = Object.entries(descriptions)
      .filter(([, entry]) => entry.applied)
      .map(([id]) => id);
    if (!context || appliedIds.length === 0) return;

    setIsUndoingAll(true);
    setStatus("Restoring the original markup for every applied draft");
    let restored = 0;
    try {
      for (const id of appliedIds) {
        const item = context.imageAudit.items.find((candidate) => candidate.id === id);
        if (!item) continue;
        try {
          setContext(await restoreAlt(item));
          setDescriptions((current) => ({
            ...current,
            [id]: { ...current[id], applied: false },
          }));
          clearRowError(id);
          restored += 1;
        } catch (error: unknown) {
          setRowError(id, errorText(error, "Could not undo this change."));
        }
      }
      setStatus(
        restored === appliedIds.length
          ? `Undid ${restored} applied ${restored === 1 ? "draft" : "drafts"}. The page markup is original again.`
          : `Undid ${restored} of ${appliedIds.length} drafts. Details are in the remaining rows.`,
      );
    } finally {
      setIsUndoingAll(false);
    }
  };

  const startSpeech = async (text: string, activeStatus: string) => {
    setIsSpeaking(true);
    try {
      await speakEnglish(text, voiceName || undefined, (event) => {
        if (["end", "cancelled", "interrupted", "error"].includes(event.type)) {
          setIsSpeaking(false);
        }
      });
      setStatus(activeStatus);
    } catch (error: unknown) {
      setIsSpeaking(false);
      setStatus(errorText(error, "Speech could not start."));
    }
  };

  const speakSelection = async () => {
    try {
      const page = await getActivePageContext();
      setContext(page);
      if (!page.selectedText) {
        setStatus("Select English text on the page first.");
        return;
      }
      await startSpeech(page.selectedText, "Speaking selected text");
    } catch (error: unknown) {
      setStatus(errorText(error, "Unable to read the current selection."));
    }
  };

  const speakPage = async () => {
    try {
      const page = await getActivePageContext();
      setContext(page);
      if (!page.mainText) {
        setStatus("No readable main content was found on this page.");
        return;
      }
      await startSpeech(page.mainText, "Speaking the current page");
    } catch (error: unknown) {
      setStatus(errorText(error, "Unable to read the current page."));
    }
  };

  const speakTranscript = async (item: MediaAuditItem) => {
    if (!item.transcript) {
      setStatus("This media exposes a text track, but its cues are not loaded yet.");
      return;
    }
    await startSpeech(item.transcript, "Speaking the available English transcript");
  };

  const stopSpeech = async () => {
    try {
      await stopSpeaking();
      setIsSpeaking(false);
      setStatus("Speech stopped");
    } catch (error: unknown) {
      setStatus(errorText(error, "Speech could not be stopped."));
    }
  };

  const updateReadingProfile = async (reset: boolean) => {
    const requested: ReadingProfile = reset
      ? { textScale: 100, highContrast: false }
      : readingProfile;
    setStatus(reset ? "Restoring the page's original presentation" : "Applying reading comfort locally");

    try {
      const response = await sendExtensionRequest(
        reset
          ? { type: "RESET_READING_PROFILE" }
          : { type: "APPLY_READING_PROFILE", ...requested },
      );
      if (!response.ok) throw new Error(response.error);
      if (!("data" in response)) {
        throw new Error("No reading-profile state returned.");
      }
      const parsed = readingProfileSchema.safeParse(response.data);
      if (!parsed.success) throw new Error("Clariway received an invalid reading profile.");
      setReadingProfile(parsed.data);
      setStatus(reset ? "Original page presentation restored" : "Reading comfort applied on this device");
    } catch (error: unknown) {
      setStatus(errorText(error, "Unable to update reading comfort."));
    }
  };

  const runProbe = async (preference: InferencePreference) => {
    setIsProbing(true);
    setStatus(preference === "on-device" ? "Preparing the on-device model" : "Requesting cloud inference");
    try {
      const result = await runTextProbe(preference, onDownloadProgress);
      const source = result.source === "on_device" ? "on device" : "in the cloud";
      if (result.source === "on_device") setDeviceStatus("available");
      setStatus(`Firebase AI Logic verified ${source}: ${result.text}`);
    } catch (error: unknown) {
      setStatus(
        preference === "in-cloud"
          ? normalizeAIServiceError(error).message
          : errorText(error, "The on-device model could not start."),
      );
    } finally {
      setIsProbing(false);
    }
  };

  return {
    state: {
      context,
      status,
      deviceStatus,
      voices,
      voiceName,
      isSpeaking,
      isProbing,
      isInspecting,
      busyImageId,
      isBatching,
      descriptions,
      declined,
      rowErrors,
      readingProfile,
      routingActivity,
      isBusy: isProbing || isInspecting || isBatching || isUndoingAll || busyImageId !== null,
    },
    actions: {
      inspectPage,
      describeMissing,
      describeOne,
      showOnPage,
      sendToCloud,
      declineCloud,
      requestCloudDescription,
      mutateAlt,
      undoAll,
      updateReadingProfile,
      speakSelection,
      speakPage,
      speakTranscript,
      stopSpeech,
      runProbe,
      setReadingProfile,
      setVoiceName,
    },
  };
}
