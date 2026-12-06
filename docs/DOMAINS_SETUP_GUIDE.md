# Free (`$0`) Custom Subdomain & Website Setup Guide

Host both the **CodePulse Official Website (`docs/index.html`)** and **Youssif Developer Portfolio (`templates/personal-portfolio-youssif/index.html`)** for **$0** using GitHub Pages + community subdomain registries.

## 1. Enable GitHub Pages on `codepulse-oss/CodePulse`
1. Open **Settings -> Pages** on `github.com/codepulse-oss/CodePulse`.
2. Select **Deploy from a branch** -> Branch **`main`** -> Folder **`/docs`** -> Save.
3. Site goes live immediately at `https://codepulse-oss.github.io/CodePulse/`.

## 2. Claim Free `codepulse.is-a.bot` Subdomain
1. Fork `is-a-dev/register` (or the active `is-a-bot` community registry).
2. Add [`docs/domains/is-a-bot/codepulse.json`](./domains/is-a-bot/codepulse.json) as `domains/codepulse.json` and open a PR.

## 3. Claim Free `youssif.is-a.dev` Portfolio Domain
1. Create a public repo `ymorningstar/ymorningstar.github.io` and copy [`templates/personal-portfolio-youssif/index.html`](../templates/personal-portfolio-youssif/index.html) as `index.html`.
2. Fork `is-a-dev/register`, copy [`docs/domains/is-a-dev/youssif.json`](./domains/is-a-dev/youssif.json) to `domains/youssif.json`, and open a PR.
