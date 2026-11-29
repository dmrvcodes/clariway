# Firebase setup for local development

Clariway uses the existing Firebase project `clariway-1262e` and Firebase AI
Logic with the Gemini Developer API backend.

## 1. Enable Firebase AI Logic

In Firebase Console, open **Build > AI Logic** for `clariway-1262e`, choose the
Gemini Developer API provider, and complete the activation flow. The extension
already contains its public Firebase web configuration in `src/firebase/app.ts`.

## 2. Enable App Check development mode

Cloud requests through Firebase AI Logic require App Check. On-device inference
uses a separate Firebase app instance without App Check and needs none of this
setup. In the project root, create the ignored file `.env.local` with:

    VITE_APP_CHECK_DEBUG=true

If you already registered a token for this Chrome profile, set that exact
value as `VITE_APP_CHECK_DEBUG_TOKEN` in `.env.local`. This avoids generating a
different profile token. Keep the value only in `.env.local`; never commit it.
When this variable is set, it takes precedence over generated debug tokens.

Build the extension and load `dist` from `chrome://extensions`. Open the side
panel's inspector (right-click the panel, **Inspect**), trigger
**Test cloud AI**, and copy the App Check debug token Firebase logs there.

In Firebase Console, go to **Build > App Check > Apps** and select the Web app
whose app ID is configured in `src/firebase/app.ts`. Open **Manage debug
tokens** for that app and register the token printed by this Chrome profile.
The token is profile-specific; a token registered for another Chrome profile,
app ID, or old extension setup does not validate this request. Reload the
extension and run **Test cloud AI** again after registration.

If the extension reports `Firebase App Check token is invalid`, it means this
profile's current debug token is not accepted for the configured Firebase Web
app. Re-check the app association and token entry before changing the reCAPTCHA
site key. Do not paste the token into chat, source files, or Devpost.

Keep the token local. It authorizes development traffic and must never be put in
the repository, a demo video, or the Devpost submission.

## 3. Verify enforcement after confirmation

Firebase AI Logic should be marked **Enforced** in **Security > App Check > APIs**.
Firebase's AI Logic setup normally enables this automatically. Once both
diagnostics succeed, verify that status and re-run them, including the on-device
path on Chrome 139 or newer.

## 4. Verify Gemini API project access

App Check success does not guarantee that the Gemini Developer API accepts
inference for the project. Run **Test cloud AI** after registering the debug
token. If Firebase returns `403` with `project-unavailable`, the project does
not currently have Gemini Developer API access. Use hackathon quota or an
authorized Firebase project with free-tier access, then rebuild and reload the
extension. App Check and model access are separate checks.

Do not change models to work around this response: project access is rejected
before model inference.

## Production note

The debug provider is only for the hackathon development build. A public browser
release needs a production attestation strategy registered in App Check. Do not
publish this build with `VITE_APP_CHECK_DEBUG=true`.
