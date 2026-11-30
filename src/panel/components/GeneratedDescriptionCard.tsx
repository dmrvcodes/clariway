import type { ImageDescriptionResult } from "../../firebase/ai";

interface GeneratedDescriptionCardProps {
  id: string;
  imageNumber: number;
  result: ImageDescriptionResult;
  applied: boolean;
}

const sourcePhrase = (source: ImageDescriptionResult["source"]): string => {
  if (source === "on_device") return "drafted on this device";
  if (source === "in_cloud") return "drafted in the cloud";
  return "drafted";
};

/** The generated alt text, framed. Focus lands here after a description completes. */
export function GeneratedDescriptionCard({
  id,
  imageNumber,
  result,
  applied,
}: GeneratedDescriptionCardProps) {
  return (
    <p className="draft" id={`description-${id}`} tabIndex={-1} data-source={result.source}>
      <span className="visually-hidden">
        Image {imageNumber}, {applied ? "applied to the page" : sourcePhrase(result.source)}:{" "}
      </span>
      {result.altText}
    </p>
  );
}
