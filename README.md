# TribuCrate 2.2.0

Manifest V3 extension for Discogs collections, wantlists and folders, with YouTube playback in a dedicated tab.

- Browse collection folders, create or rename folders, and move record copies between folders.
- Pin folders to the shelf and personalize crate/folder artwork with your own PNG, JPG or SVG (up to 5 MB).
- Discogs token persists in this browser profile; optional YouTube API key lasts for the session. Local extension storage is restricted to trusted contexts.

## Install / update

Extract the extension ZIP. Open `brave://extensions` or `chrome://extensions`, enable Developer mode, select **Load unpacked**, and choose the directory containing `manifest.json`. For an existing unpacked installation, replace files in its existing directory and click **Reload** to preserve its extension identity and settings. Click the extension action to open TribuCrate. No build step or npm dependencies.

Open Settings and enter your own Discogs token and optional YouTube Data API key. Folder creation, renaming and moving records update your Discogs collection when you invoke them. Use artwork you own or may redistribute. Never share credentials or browser profile data.

## Verification

JavaScript syntax, manifest/resource references, offline folder API behavior and browser smoke checks are performed for this snapshot. Live Discogs writes and logged-in YouTube playback require manual verification with your own account.

## License and assets

Original code: MIT, Copyright (c) 2026 TribulationInc contributors. IBM Plex Mono retains the SIL OFL in `assets/ibm-plex-mono-OFL.txt`. The existing public geometric placeholder artwork/icons are retained: supplied local photos and unverified icons are excluded. Users may choose their own artwork locally.
