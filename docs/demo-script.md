# Three-minute demo script

Language: English. Target duration: 2:30–2:45. The primary audience is people who
use screen readers. Record a clean Chrome profile with only Clariway pinned.
Never show DevTools console output containing an App Check debug token.

## 0:00–0:20 — problem and promise

> People who use screen readers still meet images with no alt text. Clariway
> finds those gaps and creates reviewable descriptions, starting on-device. A
> cloud request only happens after the user inspects and approves its payload.

Show the W3C CityLights inaccessible demo and open the Clariway side panel.

## 0:20–0:45 — bounded local audit

Point at the header badge **Gemini Nano ready**. Click **Scan this page**. Show
the sentence "X of Y images have no description" and "Checked on this device.
Nothing was sent." State that the page audit is local and Clariway requests
`activeTab`, not blanket access to browsing history.

## 0:45–1:25 — real on-device multimodal AI

Click **Describe N images on this device**. Each image scrolls to the middle of
the page before its crop is taken. While it runs:

> The screenshot is cropped locally. Firebase AI Logic calls Gemini Nano with
> `ONLY_ON_DEVICE`; this path uses no App Check instance and makes no Firebase
> request.

Show the **Draft · on device** badges, the framed alt text, and the bottom line
"N on device · 0 sent to cloud".

## 1:25–1:55 — explicit cloud boundary

Click **Improve in cloud** on one row. Read the consent sentence, then expand
**Show exactly what's sent**.

> Cloud is never an automatic fallback. Clariway freezes exactly this crop and
> bounded context. Nothing leaves the device until I click Send this image.

Click **Send this image** only when project access is fixed. Show the
**Draft · cloud** badge and "1 sent to cloud" in the bottom line.

## 1:55–2:20 — user control

Click **Apply** and show the missing count decrease. Click **Show on page** to
outline that image in the tab. Click **Undo all** and show exact restoration.
This is a temporary preview; Clariway does not edit the site's source code or
publish a change.

## 2:20–2:40 — speech and hearing support

Open **More tools** from the header. Briefly show caption/transcript detection
and the option to read selected English text aloud. Mention that local voices
are preferred and online voices are labelled.

## 2:40–2:50 — close

> Clariway gives screen-reader users a way to review missing image descriptions,
> with local-first AI, explicit cloud consent, and reversible page changes.

## Recording fallback

Do not record the raw `403 project-unavailable` state as the final demo. If cloud
access is still blocked on 28 November, record all local and consent steps, then
pause publication until the Firebase project is repaired. Never fake a cloud badge.
