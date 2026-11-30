import { useState } from "react";
import type { ImageAuditItem, PageContext } from "../../core/messages";
import { imageNumber } from "../useClariwayPanel";
import { CloudConsentCard } from "./CloudConsentCard";
import { GeneratedDescriptionCard } from "./GeneratedDescriptionCard";
import type { DeclinedImages, DescriptionEntries, DescriptionEntry, RowErrors } from "../types";

interface ImageAuditResultsProps {
  context: PageContext;
  descriptions: DescriptionEntries;
  declined: DeclinedImages;
  rowErrors: RowErrors;
  isBusy: boolean;
  busyImageId: string | null;
  onDescribeOne: (item: ImageAuditItem) => void;
  onShowOnPage: (item: ImageAuditItem) => void;
  onSendToCloud: (item: ImageAuditItem) => void;
  onDeclineCloud: (item: ImageAuditItem) => void;
  onToggleApply: (item: ImageAuditItem, restore: boolean) => void;
  onRequestCloud: (item: ImageAuditItem) => void;
}

type BadgeTone =
  | "missing"
  | "busy"
  | "consent"
  | "draft"
  | "cloud"
  | "applied"
  | "error"
  | "kept"
  | "neutral";

const shorten = (value: string, limit: number): string =>
  value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;

const isPreviewable = (source: string): boolean => /^(https?:|data:image\/)/u.test(source);

const rowBadge = (
  item: ImageAuditItem,
  entry: DescriptionEntry | undefined,
  isDeclined: boolean,
  isWorking: boolean,
  error: string | undefined,
): { text: string; tone: BadgeTone } => {
  if (isWorking) return { text: "Working…", tone: "busy" };
  if (error) return { text: "Needs attention", tone: "error" };
  if (entry?.cloudRequest) return { text: "Needs your OK", tone: "consent" };
  if (entry?.result) {
    if (entry.applied) return { text: "Applied to page", tone: "applied" };
    if (entry.result.source === "in_cloud") return { text: "Draft · cloud", tone: "cloud" };
    if (entry.result.source === "on_device") return { text: "Draft · on device", tone: "draft" };
    return { text: "Draft", tone: "draft" };
  }
  if (isDeclined) return { text: "Kept on device", tone: "kept" };
  if (item.state === "missing") return { text: "No description", tone: "missing" };
  if (item.state === "ignored") return { text: "Hidden from screen readers", tone: "neutral" };
  return { text: "Has alt text", tone: "neutral" };
};

export function ImageAuditResults({
  context,
  descriptions,
  declined,
  rowErrors,
  isBusy,
  busyImageId,
  onDescribeOne,
  onShowOnPage,
  onSendToCloud,
  onDeclineCloud,
  onToggleApply,
  onRequestCloud,
}: ImageAuditResultsProps) {
  const [showAll, setShowAll] = useState(false);
  const { items, audited } = context.imageAudit;
  // Rows Clariway touched stay listed after Apply, when the image gains alt text.
  const needsWork = items.filter((item) => item.state === "missing" || descriptions[item.id]);
  const visibleItems = showAll ? items : needsWork;
  const hiddenCount = items.length - needsWork.length;

  return (
    <section className="image-results" aria-labelledby="image-list-title">
      <h2 id="image-list-title" className="visually-hidden">
        {showAll ? "All checked images" : "Images without descriptions"}
      </h2>

      {visibleItems.length > 0 && (
        <ul className="image-list">
          {visibleItems.map((item) => {
            const entry = descriptions[item.id];
            const error = rowErrors[item.id];
            const number = imageNumber(item);
            const isWorking = busyImageId === item.id;
            const isDeclined = Boolean(declined[item.id]);
            const badge = rowBadge(item, entry, isDeclined, isWorking, error);
            // Headings only: surrounding text is often navigation, such as a language list.
            const near = item.heading;
            const previewSrc =
              entry?.input.imageDataUrl ?? (isPreviewable(item.source) ? item.source : null);
            const canDescribe = item.state === "missing" && !entry;
            const describeText = isWorking
              ? "Describing…"
              : isDeclined || error
                ? "Try again"
                : "Describe";
            const showDraftActions = Boolean(entry?.result && !entry.cloudRequest);

            return (
              <li
                key={item.id}
                className="image-row"
                data-tone={badge.tone}
                aria-labelledby={`row-title-${item.id}`}
              >
                <div className="row-head">
                  {previewSrc ? (
                    <img
                      className="row-thumb"
                      src={previewSrc}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="row-thumb row-thumb-empty" aria-hidden="true">
                      No preview
                    </span>
                  )}
                  <div className="row-title-block">
                    <h3 id={`row-title-${item.id}`}>Image {number}</h3>
                    <span className="row-badge" data-tone={badge.tone}>{badge.text}</span>
                  </div>
                </div>

                {near && <p className="row-near">Near “{shorten(near, 70)}”</p>}
                {!entry?.result && item.alt && (
                  <p className="row-near">Current alt: “{shorten(item.alt, 70)}”</p>
                )}
                {error && <p className="row-error">{error}</p>}

                {entry?.result && (
                  <GeneratedDescriptionCard
                    id={item.id}
                    imageNumber={number}
                    result={entry.result}
                    applied={entry.applied}
                  />
                )}

                {entry?.cloudRequest && (
                  <CloudConsentCard
                    id={item.id}
                    imageNumber={number}
                    input={entry.input}
                    request={entry.cloudRequest}
                    hasLocalResult={entry.result !== null}
                    isBusy={isBusy}
                    isSending={isWorking}
                    onSend={() => onSendToCloud(item)}
                    onDecline={() => onDeclineCloud(item)}
                  />
                )}

                <div className="row-actions">
                  {showDraftActions && entry && (
                    <button
                      type="button"
                      className="small-button"
                      disabled={isBusy}
                      aria-label={entry.applied ? `Undo image ${number}` : `Apply draft to image ${number}`}
                      onClick={() => onToggleApply(item, entry.applied)}
                    >
                      {entry.applied ? "Undo" : "Apply"}
                    </button>
                  )}
                  {showDraftActions && entry?.result?.source === "on_device" && !entry.applied && (
                    <button
                      type="button"
                      className="small-button secondary"
                      disabled={isBusy}
                      aria-label={`Improve in cloud: image ${number}`}
                      onClick={() => onRequestCloud(item)}
                    >
                      Improve in cloud
                    </button>
                  )}
                  {canDescribe && (
                    <button
                      type="button"
                      id={`describe-${item.id}`}
                      className="small-button secondary"
                      disabled={isBusy}
                      aria-label={`${describeText} image ${number}`}
                      onClick={() => onDescribeOne(item)}
                    >
                      {describeText}
                    </button>
                  )}
                  <button
                    type="button"
                    className="small-button secondary"
                    disabled={isBusy}
                    aria-label={`Show on page: image ${number}`}
                    onClick={() => onShowOnPage(item)}
                  >
                    Show on page
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hiddenCount > 0 && (
        <button
          type="button"
          className="link-button"
          aria-pressed={showAll}
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? "Show only images without descriptions" : `Show all ${audited} checked images`}
        </button>
      )}
    </section>
  );
}
