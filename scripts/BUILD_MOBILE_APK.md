# Build TicketShield Android APK

Run this command from the `FE_CapstoneProject` repository:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-mobile-apk.ps1
```

The script performs the following actions:

1. Verifies the current Expo login.
2. Runs TypeScript checks, mobile tests, and Expo Doctor.
3. Builds the `preview` Android profile with production Expo variables.
4. Waits for Expo EAS to finish.
5. Downloads the APK to:

```text
artifacts/mobile/TicketShield-Android.apk
```

The `artifacts/` directory is ignored by Git. If an APK already exists, the
script preserves it with a timestamp before downloading the new APK.

## Options

Skip local checks only when troubleshooting:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-mobile-apk.ps1 -SkipChecks
```

Clear the EAS build cache:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-mobile-apk.ps1 -ClearCache
```

## Publish the APK

Create a new GitHub Release:

```text
https://github.com/LinhTran3568/FE_CapstoneProject/releases/new
```

Use a new tag such as `mobile-v1.0.1` and upload this exact file:

```text
artifacts/mobile/TicketShield-Android.apk
```

Keep the asset name `TicketShield-Android.apk` so the permanent latest-release
download URL remains unchanged:

```text
https://github.com/LinhTran3568/FE_CapstoneProject/releases/latest/download/TicketShield-Android.apk
```

The script does not commit, push, merge, create tags, or publish releases.
