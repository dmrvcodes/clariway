import { buildAltTextContext, type ImageDescriptionInput } from "../../core/alt-text";
import type { CloudRequest } from "../types";

const reasonText: Record<CloudRequest["reason"], string> = {
  "device-unavailable": "Gemini Nano is not available on this device.",
  "device-failed": "Gemini Nano could not describe this image.",
  "second-opinion": "A larger cloud model may write a more detailed description.",
};

const shorten = (value: string, limit: number): string =>
  value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;

const joinWithAnd = (parts: string[]): string =>
  parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

interface CloudConsentCardProps {
  id: string;
  imageNumber: number;
  input: ImageDescriptionInput;
  request: CloudRequest;
  hasLocalResult: boolean;
  isBusy: boolean;
  isSending: boolean;
  onSend: () => void;
  onDecline: () => void;
}

export function CloudConsentCard({
  id,
  imageNumber,
  input,
  request,
  hasLocalResult,
  isBusy,
  isSending,
  onSend,
  onDecline,
}: CloudConsentCardProps) {
  const context = buildAltTextContext(input.page, input.image);

  // Name every field that leaves the device; the details list shows exact values.
  const sentParts = ["this crop"];
  if (context.pageTitle) sentParts.push(`the page title “${shorten(context.pageTitle, 40)}”`);
  if (context.pageDescription) sentParts.push("the page description");
  if (context.nearbyText) sentParts.push("nearby text");
  sentParts.push("the image's size and link status");

  const sentFields = [
    { label: "Page title", value: context.pageTitle || "(empty)" },
    { label: "Page description", value: context.pageDescription || "(empty)" },
    { label: "Nearby text", value: context.nearbyText || "(empty)" },
    { label: "Image size", value: context.intrinsicSize },
    { label: "Link or button", value: context.interactive ? "Yes" : "No" },
  ];

  return (
    <div
      className="consent"
      id={`consent-${id}`}
      tabIndex={-1}
      role="group"
      aria-labelledby={`consent-title-${id}`}
    >
      <p className="consent-question" id={`consent-title-${id}`}>
        <span className="visually-hidden">Image {imageNumber}: </span>
        Send to Gemini in the cloud?
      </p>
      <p>
        Only {joinWithAnd(sentParts)} will be sent. Nothing has been sent yet.
      </p>
      <p className="consent-reason">{reasonText[request.reason]}</p>
      <details className="consent-details">
        <summary>Show exactly what's sent</summary>
        <img src={input.imageDataUrl} alt="The exact image crop that would be sent" />
        <dl>
          {sentFields.map((field) => (
            <div key={field.label}>
              <dt>{field.label}</dt>
              <dd>{field.value}</dd>
            </div>
          ))}
        </dl>
        {hasLocalResult && <p className="consent-note">Your on-device draft is not included.</p>}
        {request.detail && <p className="consent-note">Technical reason: {request.detail}</p>}
      </details>
      <div className="consent-actions">
        <button
          type="button"
          className="small-button"
          disabled={isBusy}
          onClick={onSend}
        >
          {isSending ? "Sending…" : "Send this image"}
        </button>
        <button
          type="button"
          className="small-button secondary"
          disabled={isBusy}
          onClick={onDecline}
        >
          Keep on device
        </button>
      </div>
    </div>
  );
}
