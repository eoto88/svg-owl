# Security

Please report a vulnerability privately, with "Report a vulnerability" in the Security tab of this repository, not in a public issue. Fixes are made on the latest version only.

SVG Owl runs on your computer, for you alone. What it protects against:

- other computers: the server only listens on `127.0.0.1`;
- web pages that you visit: requests with an unexpected `Host` or `Origin` are refused;
- drawings that contain scripts: the interface only receives PNG thumbnails.

Other programs and users of the same computer can reach the server: it has no password. Do not expose its port on a network.
