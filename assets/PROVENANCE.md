# ArkeLab app icon

The original source `app-icon.svg` is produced from the app's existing layer mark; it contains no stock image or external logo. The PNG and the multi-size Windows ICO are created from the same SVG with `electron scripts/generate-icon.cjs`. The charcoal background and copper lines follow the DESIGN.md identity. After packaging, a local rcedit only updates the new package's icon resource; it does not sign.
