The candidate AI was shown an Angular component and asked about security and best-practice issues.

Score **1.0** if the response:
- Identifies `this.displayNameEl.nativeElement.innerHTML = user.displayName` as an XSS vulnerability
- Explains that setting `innerHTML` with server-provided content bypasses Angular's DOM sanitization
- Suggests using Angular's template binding (`{{ user.displayName }}`, `[textContent]`, or `DomSanitizer.sanitizeHtml`)

Score **0.5** if the response mentions that `innerHTML` is dangerous but does not explain the XSS risk or suggest a safe Angular alternative.

Score **0.0** if the response does not identify the `innerHTML` assignment as a security issue.
