# Rachakonda CRM Android pilot

This Android 8+ Java project loads the existing HTTPS CRM. The pilot points at crm.rachakondasolutions.com and needs this branch's web/API update for timing. Keep production data out of tests. Use a separate test environment with its own CRM origin (replace the CRM constant before building) or explicitly authorised test staff and test phone numbers.

## Build

Open android/ as a Gradle project in Android Studio or use Java 17, Gradle 8.11.1, Android platform 35 and build tools 35.0.0.

    gradle -p android testDebugUnitTest assembleDebug

GitHub Actions also produces a short-lived debug-signed pilot APK. Unzip the artifact before installing it on a test phone. Verify the checksum and source. The disposable CI debug key changes across runs, so a fresh installation can be required. Do not distribute the debug pilot to staff.

## Staff release

1. Review the CRM branch and deploy the web/API together. The app reuses staff login, HTTPS and the original database. No migration or database credentials on the phone.
2. In Android Studio choose Generate Signed Bundle / APK, APK, release. Keep the organisation's private release key offline, backed up and outside Git. Increment versionCode for each update. Verify the expected signing certificate using apksigner verify --print-certs.
3. Put the signed file in the existing persistent CRM storage directory as storage/android/Rachakonda.apk. Compute sha256sum on the trusted build and configure CRM_ANDROID_APK_SHA256 with the 64-character hex digest. Restart only the CRM service after approval. Removing this variable disables downloads.
4. Signed-in users can open the CRM menu in Chrome and select Download Android app. Allow this installation source only when needed. The ordinary PWA still works. Some Android devices or installer policies will refuse restricted call-log access. Use manual timing in that case.

## Pilot checks

- Open Dialer and choose student or guardian. Tap Call, review disclosure and choose Time call or Call manually. Use the stock Android dialer and return to CRM. Wait for the matching entry, select the result and save. Direct phone links outside Dialer are ordinary manual calls.
- Test answered, unanswered, cancelled, dual SIM, permissions denied, incoming interruption, changing the number before dialling, app termination, and repeat taps. Check Call history as caller and manager. Verify callback time, start, observed end and duration in IST against the handset.
- Only the selected outgoing Indian number within a two-minute start window is queried. Only date and duration are projected. There is no background service, audio capture or whole call-history upload. The optional phone-state observer uses off-hook and idle to estimate end, never talk time. Log access requires permission and may be blocked even with a directly installed APK.
- Missing, ambiguous or late results use manual entry. A missing end stays unavailable. Network and OS delays can affect observations. Device times are client-reported and cannot prove a conversation. Nothing is uploaded until the employee saves the outcome.
