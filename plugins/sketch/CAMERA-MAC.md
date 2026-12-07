# Using the camera on a Mac

Obsidian for Mac isn't allowed to use the camera, so **Scan paper** uses a small helper app,
**Odd Sketch Camera**. You set it up once on each Mac. It takes a few minutes.

Without it you can still scan: take a photo with your phone and use **Use file**, drop it on the
window or paste it.

## Setting it up

Open **Terminal** (press ⌘Space, type `Terminal`, press Enter) and do these in order.

1. **Install Homebrew**, a tool that installs other tools. Skip this if `brew --version` already
   shows a number. Follow the one line shown on [brew.sh](https://brew.sh), including the "Next
   steps" it prints at the end.

2. **Install ffmpeg**, which reads the camera:

   ```sh
   brew install ffmpeg
   ```

3. **Create Odd Sketch Camera**:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/bloccooo/oddsidian/main/plugins/sketch/helper/build.sh | sh
   ```

   This puts the app in your own `Applications` folder. You don't need to open it yourself.

4. Back in Obsidian, open **Scan paper** (or press **Try again**). When your Mac asks to let
   "Odd Sketch Camera" use the camera, click **Allow**.

## If something goes wrong

- **No picture, and your Mac didn't ask:** check **System Settings → Privacy & Security → Camera**
  and turn on Odd Sketch Camera. If it isn't listed, run this and try again:

  ```sh
  tccutil reset Camera studio.blocco.odd-sketch-camera
  ```

- **It says the helper is out of date:** run step 3 again.
- **Removing it:** delete `Odd Sketch Camera` from the `Applications` folder in your home folder.

## What it does

The script ([helper/build.sh](helper/build.sh)) makes an app that only runs while the scan window
shows the camera. The picture goes from the app to Obsidian on your Mac; nothing is sent anywhere.
