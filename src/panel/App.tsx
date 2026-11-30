import { AdditionalAccessibilityTools, moreToolsId } from "./components/AdditionalAccessibilityTools";
import { ImageAuditResults } from "./components/ImageAuditResults";
import {
  describableImages,
  describeBatchSize,
  useClariwayPanel,
  type DeviceStatus,
} from "./useClariwayPanel";
import "./styles.css";

const deviceLabels: Record<DeviceStatus, string> = {
  checking: "Checking local AI…",
  available: "Gemini Nano ready",
  downloadable: "Gemini Nano downloads on first use",
  downloading: "Gemini Nano downloading",
  unavailable: "Local AI off — cloud only with your OK",
};

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

const openMoreTools = () => {
  const details = document.getElementById(moreToolsId);
  if (!(details instanceof HTMLDetailsElement)) return;
  details.open = true;
  details.scrollIntoView({ block: "start" });
  details.querySelector("summary")?.focus();
};

export function App() {
  const { state, actions } = useClariwayPanel();
  const { context, descriptions, declined, routingActivity } = state;

  const describeCount = context
    ? Math.min(describeBatchSize, describableImages(context, descriptions, declined).length)
    : 0;
  const appliedCount = Object.values(descriptions).filter((entry) => entry.applied).length;
  const cloudSends = routingActivity.approvedCloudSends;
  const describeLabel = state.isBatching
    ? "Describing…"
    : state.deviceStatus === "unavailable"
      ? `Prepare ${describeCount} ${plural(describeCount, "image", "images")} for your review`
      : `Describe ${describeCount} ${plural(describeCount, "image", "images")} on this device`;

  return (
    <main>
      <header className="panel-header">
        <h1>Clariway</h1>
        <span className="model-badge" data-status={state.deviceStatus}>
          {deviceLabels[state.deviceStatus]}
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label="More tools"
          title="More tools"
          aria-controls={moreToolsId}
          onClick={openMoreTools}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        </button>
      </header>

      <section className="action-block" aria-labelledby="audit-summary" aria-busy={state.isBusy}>
        {context ? (
          <>
            <h2 id="audit-summary" tabIndex={-1}>
              {context.imageAudit.missing === 0
                ? `All ${context.imageAudit.audited} checked images have a description`
                : `${context.imageAudit.missing} of ${context.imageAudit.audited} images ${plural(context.imageAudit.missing, "has", "have")} no description`}
            </h2>
            <p className="hint">
              {cloudSends === 0
                ? "Checked on this device. Nothing was sent."
                : `Checked on this device. You approved ${cloudSends} cloud ${plural(cloudSends, "request", "requests")}.`}
              {context.imageAudit.total > context.imageAudit.audited &&
                ` Checked the first ${context.imageAudit.audited} of ${context.imageAudit.total} images.`}
            </p>
            {describeCount > 0 && (
              <button
                type="button"
                className="primary-action"
                disabled={state.isBusy}
                onClick={() => void actions.describeMissing()}
              >
                {describeLabel}
              </button>
            )}
            {describeCount === 0 && context.imageAudit.missing > 0 && (
              <p className="hint">
                Every visible image without a description has a draft or a decision. Review them
                below.
              </p>
            )}
            <button
              type="button"
              className="small-button secondary"
              disabled={state.isBusy}
              onClick={() => void actions.inspectPage()}
            >
              {state.isInspecting ? "Scanning…" : "Scan again"}
            </button>
          </>
        ) : (
          <>
            <h2 id="audit-summary" tabIndex={-1}>Find images without descriptions</h2>
            <p className="hint">Clariway checks this page on your device. Nothing is sent.</p>
            <button
              type="button"
              className="primary-action"
              disabled={state.isBusy}
              onClick={() => void actions.inspectPage()}
            >
              {state.isInspecting ? "Scanning…" : "Scan this page"}
            </button>
          </>
        )}
      </section>

      <p className="status" role="status" aria-live="polite" aria-atomic="true">
        {state.status}
      </p>

      {context && (
        <ImageAuditResults
          context={context}
          descriptions={descriptions}
          declined={declined}
          rowErrors={state.rowErrors}
          isBusy={state.isBusy}
          busyImageId={state.busyImageId}
          onDescribeOne={(item) => void actions.describeOne(item)}
          onShowOnPage={(item) => void actions.showOnPage(item)}
          onSendToCloud={(item) => void actions.sendToCloud(item)}
          onDeclineCloud={actions.declineCloud}
          onToggleApply={(item, restore) => void actions.mutateAlt(item, restore)}
          onRequestCloud={actions.requestCloudDescription}
        />
      )}

      {context && (
        <footer className="routing-footer" aria-label="Privacy summary">
          <p>
            <strong>{routingActivity.onDeviceResults}</strong> on device ·{" "}
            <strong>{cloudSends}</strong> sent to cloud
          </p>
          {appliedCount > 0 && (
            <button
              type="button"
              className="small-button secondary"
              disabled={state.isBusy}
              onClick={() => void actions.undoAll()}
            >
              Undo all
            </button>
          )}
        </footer>
      )}

      <AdditionalAccessibilityTools
        mediaAudit={context?.mediaAudit ?? null}
        readingProfile={state.readingProfile}
        voices={state.voices}
        voiceName={state.voiceName}
        isBusy={state.isBusy}
        isProbing={state.isProbing}
        isSpeaking={state.isSpeaking}
        onReadingProfileChange={actions.setReadingProfile}
        onUpdateReadingProfile={(reset) => void actions.updateReadingProfile(reset)}
        onSpeakSelection={() => void actions.speakSelection()}
        onSpeakPage={() => void actions.speakPage()}
        onSpeakTranscript={(item) => void actions.speakTranscript(item)}
        onStopSpeech={() => void actions.stopSpeech()}
        onVoiceChange={actions.setVoiceName}
        onProbe={(preference) => void actions.runProbe(preference)}
      />
    </main>
  );
}
