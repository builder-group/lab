# License Choice: GNU Affero General Public License v3.0

Date: 2026-11-29
Last reviewed: 2026-12-02
Status: accepted

## Context

Kioku is a desktop app that holds people's notes, journals and plans, connects agents to them, and runs git with the person's own credentials. People should be able to inspect what it does with their files before they trust it with them.

The license needs to:

- keep the source publicly readable, so anyone can check what the app does with their files and credentials
- be OSI-approved, so the project can be called open source without qualification
- require forks and redistributed versions to remain open under the same license
- cover the network service case without a relicense, should sync, sharing or a hosted version come later

## Options Considered

### MIT / Apache 2.0

OSI-approved, simple and broadly understood. Not the right fit because permissive licenses allow proprietary forks: a third party could take the code, close it and redistribute a competing app with no obligation to keep it open.

### GPL v3

Strong copyleft, OSI-approved, with patent protection. A reasonable fit for a desktop-only app. Not chosen because AGPL v3 gives the same protection for the desktop case and also covers the network service case, so a later server component doesn't force a relicense.

### Elastic License 2.0

Source-available, keeping the source inspectable while restricting commercial redistribution. Not the right fit because it isn't OSI-approved, so the project couldn't be called open source.

### GNU Affero General Public License v3.0

Strong copyleft, OSI-approved. Any fork or redistribution must stay AGPL v3 with its source available, and running a modified version as a service requires offering its source to that service's users.

This is the current fit.

## Decision

Kioku is licensed under the GNU Affero General Public License v3.0, in [`LICENSE`](../../LICENSE). Package metadata uses the SPDX identifier `AGPL-3.0-only`.

Files or folders may name a different license in their header or a license file of their own, for components that can't be licensed under AGPL.

## Consequences

- The source stays public and inspectable, and any distributed version stays open.
- A sync service or hosted version, if one comes, is covered without a relicense.
- The copyleft is stricter than a desktop app strictly needs, at a low cost: building Kioku takes Rust, Node and Tauri, and compliant community builds are welcome.
- Dependencies must be compatible with AGPL v3. Most of Kioku's are under permissive licenses such as MIT, Apache 2.0, BSD and ISC. A few Rust crates, such as Servo's CSS parser, are under MPL 2.0, whose copyleft covers only their own files, and the bundled Inter and Geist Mono fonts are under the SIL Open Font License 1.1. Both are compatible with AGPL v3.
- Every distributed build carries [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md), which `pnpm notices` writes from the dependencies with their licenses and texts, and which About links to.
- Code from projects under incompatible or closed licenses can't be taken in. Other apps serve as references for ideas only.

## Resources and References

- [GNU AGPL v3 full text](https://www.gnu.org/licenses/agpl-3.0.html)
- [GNU licenses FAQ](https://www.gnu.org/licenses/gpl-faq.html)
- [SPDX AGPL-3.0-only](https://spdx.org/licenses/AGPL-3.0-only.html)
- [OSI approved licenses](https://opensource.org/licenses/)
