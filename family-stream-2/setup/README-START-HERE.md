# Family Stream: start here

Two folders:
- **website/** is the app. This is the ONLY folder you put online.
- **setup/** is for you. Never put it online (the SQL file will hold your master password).

Your Supabase project: https://supabase.com/dashboard/project/lhsqnnieilouudduhfun
Everything is free and needs no card.

## 1. Pick passwords and names (2 min)
- Master password: 8+ characters, written on paper. Opens parent mode and every profile.
- ntfy topic: a long random name with no spaces, e.g. fam-k29x7q-alerts.

## 2. Database (10 min)
(Easiest: use setup/ALL-IN-ONE.sql instead of setup.sql; it has everything in one script.)
1. Open setup/setup.sql in Notepad. Find PUT-YOUR-MASTER-PASSWORD-HERE and type your master password there. Keep the quotes. Save.
2. Go to https://supabase.com/dashboard/project/lhsqnnieilouudduhfun/sql/new
3. Select all of setup.sql, copy, paste into the box, click Run. Wait for "Success".
4. (Skip if you ran ALL-IN-ONE.sql, which already includes steps 3-5.) Click New query. Paste setup-alerts.sql. Run. (If it errors about pg_net: Database > Extensions > switch on pg_net, run again.) This keeps your phone-alert name inside the database so nobody can send fake alerts.
5. Click New query. Paste setup-cleanup-schedule.sql. Run. (If it errors: Database > Extensions > switch on pg_cron, run again.)
6. Check: Table Editor > profiles shows Younger Kid and Older Kid.

## 3. Your key (3 min)
1. Open https://supabase.com/dashboard/project/lhsqnnieilouudduhfun/settings/api-keys
2. Copy the key marked "anon" (starts eyJ) or "Publishable" (starts sb_publishable_). Never the service_role or secret key.
3. Open website/app.js in Notepad. Edit line 2: const SUPABASE_ANON_KEY = 'your key';
   (There is no alert name in the website files any more.)
4. Save as app.js (not app.js.txt).

## 4. Put the app online with GitHub Pages (15 min)
1. Make a free account at https://github.com/signup
2. New repository (https://github.com/new): name family-stream, Public, Create.
3. Add file > Upload files > choose your files. Pick the 6 files INSIDE the website folder
   (index.html, app.js, sw.js, manifest.json, icon-192.png, icon-512.png). Never upload the setup folder.
4. Type a commit message (e.g. add app files). It must not be empty. Click Commit changes.
5. Settings > Pages > Source: Deploy from a branch > Branch main, folder / (root) > Save.
6. After 1-3 minutes your address is https://YOURUSERNAME.github.io/family-stream/
7. To update the app later: Add file > Upload files, drop the changed file, commit.

## 5. First sign-in
1. Open your address. Tap "Parent sign-in", enter the master password.
2. Rename the two profiles, set each child's 4-digit PIN and weekday/weekend minutes, click Save on each.
3. "Open as ___" shows the app as that child sees it, with no time counted.
4. Change the master password any time at the bottom of the dashboard.

## 6. Videos: long 1080p (the storage plan)
GitHub Releases: each file under 2 GiB, no total size or bandwidth limit. Make as many repos as you like.
High-quality 1080p is about 2.5 GB per hour, so anything over ~45 minutes must be split.

A. Encode in HandBrake (https://handbrake.fr)
   - Preset General > HQ 1080p30 Surround
   - Summary: Format MP4, Web Optimized ticked
   - Video: H.264 (x264), Constant Quality RF 20
   - Audio: AAC, Stereo, 160
   - Name with no spaces (episode1.mp4). Start Encode.
B. If the file is over 1.9 GB, split it with ffmpeg (https://ffmpeg.org/download.html).
   Windows install: winget install ffmpeg. Mac: brew install ffmpeg.
   Open a command window in the folder and run (2100 = seconds per part; lower it if a part is over 1.9 GB):
   ffmpeg -i "episode1.mp4" -map 0 -c copy -f segment -segment_time 2100 -reset_timestamps 1 -segment_format_options movflags=+faststart "episode1_part%02d.mp4"
C. Make a PUBLIC repo at https://github.com/new named family-media-1.
D. Open https://github.com/YOURNAME/family-media-1/releases/new
   Choose a tag: v1 > Create new tag. Title: Videos. Drag the files in. Wait for the bars. Publish release.
   (If uploads keep failing: GitHub CLI, https://cli.github.com, then
   gh release upload v1 file.mp4 --repo YOURNAME/family-media-1)
E. On the release page, right-click each file name > Copy link address.
F. In the app: Parent sign-in > Media. Fill title ("Episode 1 - Part 1"), creator, category, link, DATE RECORDED. Add.
G. TEST FIRST on an iPhone in Safari: play one long video and drag the bar to the middle. If it freezes, host that file on https://archive.org/create instead and use its file link.
H. Keep your original files on your own drive. Free hosts can change their rules.
I. Repo full? Make family-media-2. The app doesn't care which repo a video is in.

## 7. Yearly cleanup
- Every night the app removes videos recorded before Jan 1 of (this year minus 2). In 2026 that is before 2024. In 2027, before 2025.
- It removes the app entry only. Each January, delete the old files in your GitHub releases by hand to free the space.
- Tick "Keep forever" on any video that must never be removed.
- To preview what would go: run setup/preview-old-videos.sql in the SQL Editor.

## 8. Install on phones and tablets
It is a web app on the Home Screen. Videos stream and are never saved on the device.
- iPhone/iPad: Safari > your address > Share button > Add to Home Screen > Add. Open from the Home Screen icon.
- Android/Fire: Chrome (or Silk) > menu > Add to Home screen / Install app.
- Optional lock-in: iPhone Settings > Accessibility > Guided Access.

## 9. Watch on the TV
1. AirPlay (Apple TV and many Samsung/LG/Sony/Vizio/Roku TVs): same Wi-Fi. For Live TV use Screen Mirroring (Control Center > Screen Mirroring) because Live TV has no controls.
2. TV browser: Samsung "Internet", LG "Web Browser", Fire TV "Silk". Type your address and bookmark it. Apple TV and most Roku have no browser.
3. HDMI cable from a phone or laptop: most reliable.
4. Computer Chrome > menu > Cast.

## 10. Phone alerts
Install ntfy, tap +, subscribe to your exact topic name. Test: sign in as a child > Request a YouTuber.
The Attention Grabber (parent dashboard) reaches devices that have the app open.

## Forgot the master password
Edit setup/reset-master-password.sql (new password), run it in the SQL Editor.

## Troubleshooting
- "PIN did not match": check Table Editor > profiles, and that app.js has your key.
- Blank page: index.html must be at the top level of what you uploaded.
- Video won't play on iPhone: needs H.264 + AAC in MP4 with Web Optimized ticked.
- Parent sign-in fails: the password in setup.sql was not edited? Try PUT-YOUR-MASTER-PASSWORD-HERE, then change it in the dashboard.

## Honest limits
- The watch timer runs in the child's browser; a tech-savvy child could get around it.
- 4-digit PINs can be guessed; the master password has a 1-second delay per wrong try.
- Public GitHub/Archive links can be watched by anyone who has the link.
