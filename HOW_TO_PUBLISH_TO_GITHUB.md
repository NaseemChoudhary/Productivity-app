3# How to Publish FlowSheet to GitHub

This guide is tailored to the current state of your `Productivity` (`FlowSheet`) project.

## Current Project Status

- **Git is already initialized** in this folder.
- **Files are already staged** (ready for your first commit).
- **Current branch:** `master` (no commits yet).
- **Remote repository:** Not configured yet.
- **Git identity:** Already configured globally (`NaseemChoudhary` / `naseemchoudhary0416@gmail.com`).
- **GitHub CLI (`gh`):** Not installed (you can use Git + browser, or install `gh` if you prefer).
- **Safety check:**
  - `.gitignore` already excludes `local.properties`, `build/`, `.gradle/`, `.kotlin/`, `*.apk`, `*.aab`, `*.jks`, `*.keystore`, and `.env` files.
  - No hardcoded API keys or tokens were found in your staged files.

---

## Step 1: Create a New Repository on GitHub

1. Go to [https://github.com/new](https://github.com/new) and sign in.
2. Fill in the details:
   - **Repository name:** `FlowSheet` (or whatever name you prefer, e.g., `productivity-app`)
   - **Description:** Optional (e.g., `Android productivity app for tasks, notes, habits, and focus`)
   - **Visibility:** Choose **Public** or **Private**
3. **Important:** Do **NOT** check *"Add a README file"*, *"Add .gitignore"*, or *"Choose a license"* right now — leaving it empty avoids merge conflicts on your first push.
4. Click **Create repository**.
5. Copy the repository URL shown on the next page. It will look like:
   - **HTTPS:** `https://github.com/YOUR_USERNAME/FlowSheet.git`
   - **SSH:** `git@github.com:YOUR_USERNAME/FlowSheet.git`

---

## Step 2: Check What Will Be Committed (Optional)

Open a terminal inside `/home/mario/Desktop/Productivity` and run:

```bash
git status
```

If you want to keep this guide file **out** of GitHub, just don't stage it.  
If you **do** want to delete it later after publishing, you can simply run:

```bash
rm HOW_TO_PUBLISH_TO_GITHUB.md
```

*(Optional)* If you don't want IDE config files on GitHub, you can unstage `.idea/` before committing:

```bash
git rm -r --cached .idea
```

Then add `.idea/` to your `.gitignore` file.

---

## Step 3: Commit Your Files and Rename Branch to `main`

Run these commands in `/home/mario/Desktop/Productivity`:

```bash
git branch -M main
git commit -m "Initial commit"
```

---

## Step 4: Connect to GitHub and Push

Replace the URL below with the one you copied in Step 1:

```bash
git remote add origin https://github.com/YOUR_USERNAME/FlowSheet.git
git push -u origin main
```

---

## Step 5: Authenticate (If Git Asks for a Password)

GitHub does **not** accept your regular account password in the terminal. Use one of these methods:

### Option A: Personal Access Token (HTTPS — quickest)
1. Go to **GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)** (or [https://github.com/settings/tokens](https://github.com/settings/tokens)).
2. Click **Generate new token (classic)**.
3. Give it a note (e.g., `linux-terminal`), pick an expiration, and check the **`repo`** scope.
4. Click **Generate token** and copy it (you won't see it again).
5. When `git push` asks for:
   - **Username:** your GitHub username
   - **Password:** paste the **token** (characters won't show while pasting — just press Enter)

### Option B: SSH Key (recommended long-term)
1. Generate a key if you don't have one:
   ```bash
   ssh-keygen -t ed25519 -C "naseemchoudhary0416@gmail.com"
   ```
   *(Press Enter to accept defaults.)*
2. Display and copy your public key:
   ```bash
   cat ~/.ssh/id_ed25519.pub
   ```
3. Go to **GitHub → Settings → SSH and GPG keys → New SSH key**, paste the key, and save.
4. Switch your remote to SSH and push:
   ```bash
   git remote set-url origin git@github.com:YOUR_USERNAME/FlowSheet.git
   git push -u origin main
   ```

---

## Step 6: Verify on GitHub

Refresh your repository page in the browser (`https://github.com/YOUR_USERNAME/FlowSheet`). You should see your `app/`, `gradle/`, `build.gradle.kts`, and other project files.

---

## Step 7: Build & Share the `.apk` via GitHub Releases

Do **not** commit `.apk` files directly into your Git repository (your `.gitignore` already ignores `*.apk` and `*.aab`). Instead, attach the APK to a **GitHub Release** so anyone can download it cleanly without bloating your repo history.

### Part A: Build a Shareable APK

#### Option 1: Signed Release APK (Recommended for sharing)
A signed release APK is smaller, optimized, and lets users install future updates cleanly on top of the previous version.

1. Open this project in **Android Studio**.
2. Wait for Gradle sync to finish.
3. In the top menu, click **Build → Generate Signed App Bundle or APK...**.
4. Select **APK** and click **Next**.
5. Under **Key store path**, if you don't already have a keystore:
   - Click **Create new...**.
   - Choose a safe location **outside** this project folder (e.g., `~/keystores/flowsheet-release.jks`).
   - Set a strong **Key store password**.
   - Leave **Alias** as `key0` (or rename it, e.g., `flowsheet`), set a **Key password**, and set **Validity** (default `25` years is fine).
   - Fill in at least one certificate field (e.g., your name under **First and Last Name**).
   - Click **OK**.
   > **Important:** Back up your `.jks` file and passwords somewhere safe (like a password manager + cloud backup). You **must** use the same keystore for every future update, or Android will reject updating over the old version. Never upload the keystore to GitHub (`.gitignore` already blocks `*.jks` and `*.keystore`).
6. Enter your keystore password, alias, and key password, then click **Next**.
7. Under **Build Variants**, select **release**.
8. Click **Create** (or **Finish**).
9. When the build finishes, click **locate** in the notification popup to open the output folder (typically `app/release/app-release.apk`).
   > *Tip:* Your `app/build.gradle.kts` enables release optimization (`optimization { enable = true }`). After building, **install and test `app-release.apk` on your own phone** before sharing to make sure everything works as expected.

#### Option 2: Debug APK (Quick testing only)
You already have a debug build at:

```text
app/build/outputs/apk/debug/app-debug.apk
```

If you need to rebuild it from the terminal without opening Android Studio:

```bash
./gradlew assembleDebug
```

Debug APKs are fine for quick testing with friends, but they are larger and signed with a local debug key (so other machines can't produce compatible updates).

*(Optional)* Copy and rename the APK so the download looks clean before uploading — for example:

```bash
cp app/release/app-release.apk FlowSheet-v1.0.apk
```

*(Just remember to delete the copied `.apk` afterward or keep it outside the repo folder — `.gitignore` ignores `*.apk` either way.)*

---

### Part B: Upload the APK to GitHub Releases

1. Open your repository on GitHub (`https://github.com/YOUR_USERNAME/FlowSheet`).
2. On the right sidebar, find **Releases** and click **Create a new release** (if there are none yet, it may say **Draft a new release**).
3. Click **Choose a tag**.
4. Type `v1.0` (matching `versionName = "1.0"` in `app/build.gradle.kts`) and click **Create new tag: v1.0 on publish**.
5. Leave **Target** as `main`.
6. Set **Release title** to something clear, e.g. `FlowSheet v1.0`.
7. In the description box, write brief release notes (what the app does, features included, or what changed).
8. Scroll to **"Attach binaries by dropping them here or selecting them"**.
9. Drag and drop `FlowSheet-v1.0.apk` into that box and wait for the upload bar to finish.
10. *(Optional)* If you're only uploading a debug/test build, check **Set as a pre-release**.
11. Click **Publish release**.

---

### Part C: Share It with Everyone

You can share either:
- **Always-latest download page:**
  ```text
  https://github.com/YOUR_USERNAME/FlowSheet/releases/latest
  ```
- **Direct APK download link:**
  Right-click your uploaded `.apk` on the published release page → **Copy link address** (it looks like `https://github.com/YOUR_USERNAME/FlowSheet/releases/download/v1.0/FlowSheet-v1.0.apk`).

*(Note: Your repository must be **Public** for everyone to download the APK without needing repository access.)*

#### What users need to do to install it on Android
1. Open your link and tap the `.apk` file to download it.
2. Open the downloaded file from the notification bar or **Files / Downloads** app.
3. If prompted with *"For your security, your phone currently isn't allowed to install unknown apps from this source"*, tap **Settings → Allow from this source**, then go back and tap **Install**.
4. If Google Play Protect shows a warning about an unrecognized app (normal for APKs outside the Play Store), tap **More details → Install anyway**.

---

### Part D: Publishing Future Updates (e.g., `v1.1`)

1. Open `app/build.gradle.kts` and increment both version values:
   ```kotlin
   versionCode = 2      // Must always go up (1 -> 2 -> 3...)
   versionName = "1.1"  // Shown to users
   ```
2. Commit and push your code changes to GitHub (`git add . && git commit -m "Release v1.1" && git push`).
3. Build a new signed release APK in Android Studio using the **exact same `.jks` keystore** as before.
4. Rename it to `FlowSheet-v1.1.apk`.
5. Go to **Releases → Draft a new release**, create tag `v1.1`, upload `FlowSheet-v1.1.apk`, write what's new, and click **Publish release**.

Anyone using the `/releases/latest` link will automatically see the newest version, and existing users can install it right over `v1.0` without losing their data.

---

## Future Updates (Day-to-Day Workflow)

After making changes to your code:

```bash
git add .
git commit -m "Describe what you changed"
git push
```

*(Note: If you run `git add .` while `HOW_TO_PUBLISH_TO_GITHUB.md` is still in this folder, it will be added to your repo. Delete it or add it to `.gitignore` if you don't want it uploaded.)*

---

## Troubleshooting

- **`error: remote origin already exists`**  
  Run `git remote set-url origin <YOUR_REPO_URL>` instead of `git remote add origin ...`.

- **`rejected (fetch first)` / non-fast-forward error**  
  You probably initialized the GitHub repo with a README or license. Either delete & recreate an empty repo, or pull first:
  ```bash
  git pull origin main --allow-unrelated-histories
  git push -u origin main
  ```

- **Want to add a nice project page later?**  
  Create a `README.md` in the root folder describing what FlowSheet does and how to build it in Android Studio, then commit and push it.
