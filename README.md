# CF Vault — Codeforces Questions Library & GitHub Sync

<p align="center">
  <img src="./icons/icon128.png" alt="CF Vault Logo" width="84" />
</p>

<p align="center">
  <strong>Track your daily Codeforces solve status, ★ favourite questions, category-wise notes, and automatically push solutions to any personal, public, or private GitHub repository.</strong>
</p>

<p align="center">
  <a href="https://github.com/abhi-og/CF-Vault/archive/refs/heads/main.zip">
    <img src="https://img.shields.io/badge/⬇_Download_Extension_(ZIP)-4F46E5?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Download CF Vault Extension ZIP" />
  </a>
  <a href="#step-by-step-installation">
    <img src="https://img.shields.io/badge/Setup_Guide-5_Minutes-16A34A?style=for-the-badge" alt="5 Minute Setup Guide" />
  </a>
</p>

---

## Screenshots

### 1. Questions Library Dashboard
Track all your problems in one place—filter by **category**, **solve status** (`Solved`, `Attempted`, `Need Review`, `Unsolved`), **rating**, and **★ Favourites**, view your **daily streak**, and jump straight to any pushed GitHub solution.

![CF Vault Questions Library Dashboard](./docs/images/library-dashboard.jpg)

### 2. GitHub & Settings (Connect Any Public or Private Repo)
Connect any personal, public, or private repository by pasting its GitHub URL or `owner/repo`, picking from your account repositories, or creating a new repo directly inside CF Vault. Choose your preferred file layout and auto-push rules.

![CF Vault GitHub & Settings](./docs/images/github-settings.jpg)

### 3. Push Activity Log
Monitor every automatic and manual GitHub push with timestamps, verdicts, and one-click commit links.

![CF Vault Push Activity Log](./docs/images/push-log.jpg)

---

## Key Features

- **Solve Status & Daily Streak Tracking:** Automatically marks Accepted (`AC`) submissions as `Solved` and non-AC submissions as `Attempted`, plus manual `Need Review` and `Unsolved` states with **Solved Today** and **Daily Streak** counters.
- **★ Favourite Questions & Dedicated `favorites/` Folder:** Star problems directly on Codeforces pages, in the popup, or in the dashboard. Starred solutions are automatically mirrored into a `favorites/` folder with their own `favorites/README.md` in your GitHub repo.
- **Category-Wise Organization & Notes:** Group questions by Codeforces tags (`dp`, `graphs`, `greedy`, `implementation`, etc.) or your own custom study categories (`Daily Practice`, `Binary Search`, etc.), and save personal notes & intuition.
- **Automatic & Manual GitHub Push:** Watches Codeforces status pages and auto-pushes Accepted solutions right after judging completes—plus adds a one-click **Push** button on every submission row so you can push older or non-AC attempts anytime.
- **Clean Repository Layouts:** Choose between `solutions/<category>/<problem>.<ext>` (Clean), `solutions/<problem>.<ext>` (Minimal), or `<category>/<problem>/solution.<ext> + README.md` (Detailed).
- **Codeforces History Import & JSON Backup:** Import your past Codeforces submissions via the Codeforces Public API and export/restore your library safely as JSON (GitHub tokens are never exported).

---

## Step-by-Step Installation

### Step 1: Download the Extension
- **Option A (No Git required):** Click the **[⬇ Download Extension (ZIP)](https://github.com/abhi-og/CF-Vault/archive/refs/heads/main.zip)** button above and unzip the downloaded `CF-Vault-main.zip` folder anywhere on your computer (for example, `Documents/CF-Vault-main`).
- **Option B (Git clone):**
  ```bash
  git clone https://github.com/abhi-og/CF-Vault.git
  ```

### Step 2: Load CF Vault in Chrome / Brave / Edge
1. Open **`chrome://extensions`** in your browser.
2. Turn **ON** **Developer mode** (top-right toggle).
3. Click **Load unpacked** (top-left).
4. Select the unzipped **`CF-Vault-main`** (or cloned **`CF-Vault`**) folder containing `manifest.json`.
5. Click the puzzle-piece Extensions icon in your toolbar and **Pin** **CF Vault** for quick access.

---

## Step-by-Step Setup (Connect Your GitHub Repo)

Anyone can use CF Vault with their own **personal, public, or private** GitHub repository—no server or backend setup required.

### Step 3: Create a GitHub Personal Access Token (PAT)
1. Open [GitHub Personal Access Tokens (Classic)](https://github.com/settings/tokens/new).
2. Enter a unique **Note** (e.g., `CF Vault`) and choose an expiration.
3. Under **Select scopes**, check the **`repo`** checkbox *(required so CF Vault can push to both public and private repositories)*.
4. Click **Generate token** and copy the `ghp_...` token.

> **Using a Fine-grained PAT instead?** Under *Repository access*, pick your target repository (or *All repositories*), and under *Repository permissions*, set **Contents** to **Read and write** (and **Administration: Read and write** if you want to create new repos from CF Vault).

### Step 4: Connect Your Repository in CF Vault
1. Click the **CF Vault** icon in Chrome → click **Dashboard** → go to **GitHub & Settings**.
2. Paste your token into **Personal Access Token (PAT)** and click **Verify & Load Repos**.
3. Connect any repository in one of three ways:
   - **Paste Repo URL or `owner/repo`:** Paste e.g. `https://github.com/your-username/my-cf-repo` (or `your-username/my-cf-repo`) and click **Connect & Initialize**.
   - **Pick from Dropdown:** Select an existing repository from **Or Pick From Your Repos** and click **Connect & Initialize**.
   - **Create a New Repo:** Enter a name under *Or Create a New GitHub Repository*, choose **Private** or **Public**, and click **Create Repo**.
4. Enter your **Codeforces Handle** (e.g., `Abhay_soni`).
5. Pick your preferred **GitHub Repo File Layout** (*Clean* is recommended) and click **Save Settings**.
6. *(Optional)* Click **Sync CF History** to import your past Codeforces submissions, tags, ratings, and daily streak!

---

## Step-by-Step Usage Guide

1. **Solve a problem on Codeforces:**
   - On any Codeforces problem page (`/contest/.../problem/...` or `/problemset/problem/...`), CF Vault injects a top toolbar and sidebar card where you can:
     - Set **Solve Status** (`Unsolved`, `Attempted`, `Solved`, `Need Review`)
     - Toggle **★ Favourite**
     - Assign **Custom Categories** & **GitHub Folder Category**
     - Write **Notes & Intuition** (auto-saved)
2. **Submit your code:**
   - After submitting, Codeforces redirects to your status page (`/my` or `/problemset/status?my=on`).
   - CF Vault watches the submission until judging finishes. When it gets **Accepted**, CF Vault automatically updates your streak and pushes your code, `README.md`, `index.json`, and `favorites/` (if starred) to GitHub!
   - Want to push an older submission or a Wrong Answer / TLE attempt? Click the **Push** button next to any row in your status table.
3. **Review & Organize Anytime:**
   - Click the **CF Vault** toolbar icon for quick search, status/category/favourite filtering, and one-click syncs.
   - Open **Dashboard** for the full table explorer, Push Activity Log, and JSON backup/restore.

---

## Generated GitHub Repository Structure

With the default **Clean** layout, your synced repository stays organized with just 3–4 top-level items:

```text
<your-cf-repo>/
├── README.md                 # Summary stats, difficulty breakdown, recent activity & collapsible categories
├── index.json                # Full machine-readable question library
├── favorites/                # Auto-synced folder for ★ starred questions
│   ├── README.md
│   └── 59A-Word.py
└── solutions/                # Category-organized solutions (no per-question folder clutter)
    ├── brute-force/
    │   └── 546A-Soldier-and-Bananas.py
    └── implementation/
        ├── 59A-Word.py
        └── 791A-Bear-and-Big-Brother.py
```

---

## Privacy & Security

- **100% Client-Side:** Runs directly in your browser. All network requests go only to `https://api.github.com` and `https://codeforces.com`.
- **Local Storage Only:** Your GitHub PAT and library data stay in `chrome.storage.local` on your device.
- **Safe Backups:** Exporting JSON backups automatically strips your GitHub token.

---

## Development & Tests

No build step or bundler is required. To run the unit tests (Node.js 22+):

```bash
npm test
```
