#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const dataDir = path.join(repoRoot, 'packages', 'core', 'data');

/**
 * Reproducible offline security data generator (`retirejs-repo.json` + `nuclei-passive-rules.json`).
 * Zero runtime network dependency — keeps packaged desktop builds 100% Air-Gap ready.
 */
const RETIREJS_LIBRARIES = [
  { name: 'jQuery', extractors: ['jquery[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)', 'jQuery\\s+v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [3, 5, 0], severity: 'high', cve: 'CVE-2020-11022 / CVE-2020-11023', summary: 'DOM XSS via HTML/selector prefetches in jQuery < 3.5.0' },
  { name: 'jQuery UI', extractors: ['jquery-ui[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)', 'jQuery UI\\s+v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 13, 2], severity: 'medium', cve: 'CVE-2022-31160', summary: 'XSS in Checkboxradio widget label option in jQuery UI < 1.13.2' },
  { name: 'jQuery Migrate', extractors: ['jquery-migrate[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [3, 4, 0], severity: 'medium', cve: 'CVE-2020-11022', summary: 'Legacy jQuery DOM XSS surface via outdated migrate shim' },
  { name: 'Lodash', extractors: ['lodash[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)', '@license[\\s\\S]{0,40}Lodash\\s+(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 17, 21], severity: 'high', cve: 'CVE-2021-23337', summary: 'Prototype pollution & command injection in Lodash < 4.17.21' },
  { name: 'Underscore.js', extractors: ['underscore[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 13, 6], severity: 'high', cve: 'CVE-2021-23358', summary: 'Arbitrary code injection via template variable in Underscore < 1.13.6' },
  { name: 'Bootstrap', extractors: ['bootstrap(?:\\.bundle)?[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 3, 1], severity: 'medium', cve: 'CVE-2019-8331', summary: 'XSS in tooltip/popover data-template in Bootstrap < 4.3.1' },
  { name: 'AngularJS (1.x)', extractors: ['angular(?:\\.min)?[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 8, 3], severity: 'high', cve: 'CVE-2022-25844', summary: 'ReDoS / End-of-life XSS risks in AngularJS 1.x' },
  { name: 'Moment.js', extractors: ['moment[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [2, 29, 4], severity: 'high', cve: 'CVE-2022-31129', summary: 'ReDoS & path traversal in Moment.js < 2.29.4' },
  { name: 'Handlebars', extractors: ['handlebars[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 7, 7], severity: 'critical', cve: 'CVE-2021-23369', summary: 'Prototype pollution leading to RCE in Handlebars < 4.7.7' },
  { name: 'Mustache.js', extractors: ['mustache[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 2, 0], severity: 'medium', cve: 'RETIRE-MUSTACHE', summary: 'Legacy Mustache < 4.2.0 unescaped attribute exposure' },
  { name: 'Axios', extractors: ['axios[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 6, 0], severity: 'high', cve: 'CVE-2023-45857', summary: 'Cross-site request XSRF-TOKEN exposure in Axios < 1.6.0' },
  { name: 'DOMPurify', extractors: ['dompurify[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)', 'purify[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [2, 5, 0], severity: 'high', cve: 'CVE-2024-45801', summary: 'mXSS sanitizer bypasses reported in DOMPurify < 2.5.0' },
  { name: 'Marked', extractors: ['marked[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 0, 10], severity: 'high', cve: 'CVE-2022-21680', summary: 'ReDoS vulnerability in Marked < 4.0.10' },
  { name: 'Highlight.js', extractors: ['highlight\\.js[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [10, 4, 1], severity: 'medium', cve: 'CVE-2020-26237', summary: 'Prototype pollution in Highlight.js < 10.4.1' },
  { name: 'D3.js', extractors: ['d3[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [7, 0, 0], severity: 'medium', cve: 'CVE-2021-23445', summary: 'DOM injection / prototype hardening updates in D3 >= 7.0.0' },
  { name: 'Three.js', extractors: ['three[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)', 'three@0\\.(\\d+)\\.(\\d+)'], below: [0, 145, 0], severity: 'medium', cve: 'CVE-2020-28496', summary: 'ReDoS & legacy WebGL parser defects in old Three.js releases' },
  { name: 'Chart.js', extractors: ['chart\\.js[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [3, 9, 1], severity: 'low', cve: 'RETIRE-CHARTJS', summary: 'Outdated Chart.js release (< 3.9.1) missing canvas hardening' },
  { name: 'Socket.IO Client', extractors: ['socket\\.io[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 6, 2], severity: 'high', cve: 'CVE-2023-32695', summary: 'Uncaught exception DoS in Engine.IO / Socket.IO < 4.6.2' },
  { name: 'Vue.js (2.x EOL)', extractors: ['vue[-./@]v?(2)\\.(\\d+)\\.(\\d+)'], below: [3, 0, 0], severity: 'medium', cve: 'CVE-2024-9506', summary: 'End-of-life Vue 2.x client bundle exposed (ReDoS in template compiler)' },
  { name: 'React (Legacy < 18)', extractors: ['react(?:-dom)?[-./@]v?(1[0-7])\\.(\\d+)\\.(\\d+)'], below: [18, 0, 0], severity: 'low', cve: 'CVE-2018-6341', summary: 'Outdated React < 18 client bundle exposed in production HTML' },
  { name: 'Ember.js', extractors: ['ember[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 12, 0], severity: 'medium', cve: 'CVE-2019-16779', summary: 'XSS / out-of-support Ember.js release detected' },
  { name: 'Backbone.js', extractors: ['backbone[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 4, 1], severity: 'low', cve: 'RETIRE-BACKBONE', summary: 'Legacy Backbone.js bundle detected' },
  { name: 'Knockout.js', extractors: ['knockout[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [3, 5, 1], severity: 'medium', cve: 'CVE-2019-14862', summary: 'Client template XSS risk in Knockout < 3.5.1' },
  { name: 'CKEditor 4', extractors: ['ckeditor[-./@]v?(4)\\.(\\d+)\\.(\\d+)'], below: [5, 0, 0], severity: 'high', cve: 'CVE-2023-28439', summary: 'XSS vulnerability in CKEditor 4.x EOL branch' },
  { name: 'TinyMCE', extractors: ['tinymce[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [6, 8, 1], severity: 'high', cve: 'CVE-2024-29203', summary: 'XSS in TinyMCE HTML/iframe sanitization < 6.8.1' },
  { name: 'Quill', extractors: ['quill[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 3, 7], severity: 'high', cve: 'CVE-2021-3163', summary: 'XSS via custom attributes in Quill < 1.3.7' },
  { name: 'DataTables', extractors: ['datatables[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 13, 6], severity: 'high', cve: 'CVE-2021-23445', summary: 'HTML escape / XSS fix required for DataTables < 1.13.6' },
  { name: 'Select2', extractors: ['select2[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 0, 13], severity: 'medium', cve: 'CVE-2016-10744', summary: 'HTML rendering risk in legacy Select2 < 4.0.13' },
  { name: 'SweetAlert2', extractors: ['sweetalert2[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [11, 7, 0], severity: 'medium', cve: 'RETIRE-SWAL2', summary: 'Outdated SweetAlert2 release detected (< 11.7.0)' },
  { name: 'Leaflet', extractors: ['leaflet[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 9, 3], severity: 'low', cve: 'CVE-2021-3917', summary: 'Legacy Leaflet map library < 1.9.3 detected' },
  { name: 'Video.js', extractors: ['video\\.js[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [8, 0, 0], severity: 'medium', cve: 'CVE-2021-23414', summary: 'XSS via src track attributes in Video.js < 8.0.0' },
  { name: 'PDF.js', extractors: ['pdf\\.js[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)', 'pdfjs-dist[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [4, 2, 67], severity: 'critical', cve: 'CVE-2024-4367', summary: 'Arbitrary JavaScript execution via malicious font Matrix in PDF.js < 4.2.67' },
  { name: 'Dojo Toolkit', extractors: ['dojo[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 16, 4], severity: 'high', cve: 'CVE-2021-23450', summary: 'Prototype pollution in Dojo < 1.16.4' },
  { name: 'YUI', extractors: ['yui[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [3, 18, 2], severity: 'high', cve: 'CVE-2013-4942', summary: 'Archived/EOL YUI client bundle exposed with known Flash/DOM XSS' },
  { name: 'Prototype.js', extractors: ['prototype[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 7, 4], severity: 'high', cve: 'RETIRE-PROTOTYPEJS', summary: 'Legacy Prototype.js < 1.7.4 extends Object/Array prototypes unsafely' },
  { name: 'Zepto.js', extractors: ['zepto[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 2, 1], severity: 'medium', cve: 'RETIRE-ZEPTO', summary: 'Legacy Zepto.js bundle with unpatched DOM helpers' },
  { name: 'Plupload', extractors: ['plupload[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [2, 3, 9], severity: 'high', cve: 'CVE-2021-23562', summary: 'File upload XSS / CSRF surface in Plupload < 2.3.9' },
  { name: 'MooTools', extractors: ['mootools[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 6, 1], severity: 'high', cve: 'RETIRE-MOOTOOLS', summary: 'Unmaintained MooTools release exposed with prototype extension issues' },
  { name: 'markdown-it', extractors: ['markdown-it[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [12, 3, 2], severity: 'high', cve: 'CVE-2022-21670', summary: 'ReDoS vulnerability in markdown-it < 12.3.2' },
  { name: 'PrismJS', extractors: ['prismjs[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)', 'prism[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 27, 0], severity: 'high', cve: 'CVE-2022-23647', summary: 'ReDoS vulnerability in PrismJS < 1.27.0' },
  { name: 'MathJax', extractors: ['mathjax[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [3, 2, 0], severity: 'medium', cve: 'CVE-2021-23440', summary: 'XSS surface via untrusted macros in MathJax < 3.2.0' },
  { name: 'Dropzone.js', extractors: ['dropzone[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [5, 9, 3], severity: 'medium', cve: 'RETIRE-DROPZONE', summary: 'Legacy Dropzone < 5.9.3 MIME type spoofing edge cases' },
  { name: 'FullCalendar', extractors: ['fullcalendar[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [5, 11, 0], severity: 'medium', cve: 'CVE-2021-3765', summary: 'HTML event title XSS surface in FullCalendar < 5.11.0' },
  { name: 'Plotly.js', extractors: ['plotly[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [2, 16, 1], severity: 'high', cve: 'CVE-2022-25937', summary: 'Prototype pollution in Plotly.js < 2.16.1' },
  { name: 'SWFObject', extractors: ['swfobject[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [2, 3, 0], severity: 'high', cve: 'CVE-2013-2249', summary: 'Deprecated Adobe Flash SWFObject DOM XSS surface' },
  { name: 'jPlayer', extractors: ['jplayer[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [2, 9, 2], severity: 'high', cve: 'CVE-2015-9236', summary: 'Flash fallback XSS in jPlayer < 2.9.2' },
  { name: 'Showdown', extractors: ['showdown[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [2, 0, 0], severity: 'high', cve: 'CVE-2021-41184', summary: 'Markdown HTML injection risks in Showdown < 2.0.0' },
  { name: 'Validator.js', extractors: ['validator[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [13, 9, 0], severity: 'high', cve: 'CVE-2021-3765', summary: 'URL validation bypass / ReDoS fixes in validator < 13.9.0' },
  { name: 'Moment Timezone', extractors: ['moment-timezone[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [0, 5, 35], severity: 'medium', cve: 'CVE-2022-31129', summary: 'Legacy moment-timezone relies on vulnerable Moment.js parser' },
  { name: 'Clipboard.js', extractors: ['clipboard[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [2, 0, 11], severity: 'low', cve: 'RETIRE-CLIPBOARD', summary: 'Outdated Clipboard.js < 2.0.11 lacking strict target cleanup' },
  { name: 'Blueimp File Upload', extractors: ['jquery\\.fileupload[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [10, 32, 0], severity: 'critical', cve: 'CVE-2018-9206', summary: 'Unauthenticated file upload hazard in blueimp jQuery File Upload' },
  { name: 'Velocity.js', extractors: ['velocity[-./@]v?(\\d+)\\.(\\d+)\\.(\\d+)'], below: [1, 5, 2], severity: 'low', cve: 'RETIRE-VELOCITY', summary: 'Legacy Velocity.js < 1.5.2 jQuery/DOM animation shim' }
];

const NUCLEI_PASSIVE_RULES = [
  // Exposed dotfiles, repo artifacts & debug endpoints (strictly read-only GET/HEAD, zero mutating/exploit payloads)
  { id: 'CP-NUC-GIT-HEAD', type: 'probe', method: 'HEAD', path: '/.git/HEAD', severity: 'critical', title: 'Exposed Git repository HEAD (/.git/HEAD)', rec: 'Block /.git/ paths at CDN/web server immediately.', cwe: 'CWE-538', expectNonHtml: true },
  { id: 'CP-NUC-GIT-CONFIG', type: 'probe', method: 'GET', path: '/.git/config', severity: 'critical', title: 'Exposed Git configuration (/.git/config)', bodyMatch: '\\[core\\]', rec: 'Deny public reads to .git/config and rotate exposed remote tokens.', cwe: 'CWE-538' },
  { id: 'CP-NUC-ENV-FILE', type: 'probe', method: 'GET', path: '/.env', severity: 'critical', title: 'Publicly readable .env configuration file', bodyMatch: '(?:=|DB_|API_KEY|SECRET|TOKEN)', rec: 'Never serve .env inside web root; rotate all exposed keys immediately.', cwe: 'CWE-215', expectNonHtml: true },
  { id: 'CP-NUC-ENV-PROD', type: 'probe', method: 'GET', path: '/.env.production', severity: 'critical', title: 'Publicly readable .env.production file', bodyMatch: '(?:=|SECRET|KEY|URL)', rec: 'Remove .env* artifacts from public hosting.', cwe: 'CWE-215', expectNonHtml: true },
  { id: 'CP-NUC-ENV-LOCAL', type: 'probe', method: 'GET', path: '/.env.local', severity: 'critical', title: 'Publicly readable .env.local file', bodyMatch: '(?:=|SECRET|KEY|PASSWORD)', rec: 'Block dotfile access at reverse proxy.', cwe: 'CWE-215', expectNonHtml: true },
  { id: 'CP-NUC-SVN-ENTRIES', type: 'probe', method: 'HEAD', path: '/.svn/entries', severity: 'high', title: 'Exposed Subversion metadata (/.svn/entries)', rec: 'Block .svn metadata paths.', cwe: 'CWE-538', expectNonHtml: true },
  { id: 'CP-NUC-DS-STORE', type: 'probe', method: 'HEAD', path: '/.DS_Store', severity: 'low', title: 'Exposed macOS directory index (/.DS_Store)', rec: 'Strip .DS_Store from deployment artifacts.', cwe: 'CWE-538', expectNonHtml: true },
  { id: 'CP-NUC-HTACCESS', type: 'probe', method: 'HEAD', path: '/.htaccess', severity: 'medium', title: 'Readable server rewrite config (/.htaccess)', rec: 'Block external read access to .htaccess.', cwe: 'CWE-538', expectNonHtml: true },
  { id: 'CP-NUC-PHPINFO', type: 'probe', method: 'GET', path: '/phpinfo.php', severity: 'high', title: 'Exposed phpinfo() diagnostics page', bodyMatch: 'PHP Version', rec: 'Remove diagnostic phpinfo.php endpoints from production.', cwe: 'CWE-200' },
  { id: 'CP-NUC-ACTUATOR-ENV', type: 'probe', method: 'GET', path: '/actuator/env', severity: 'critical', title: 'Spring Boot /actuator/env publicly exposed', bodyMatch: 'activeProfiles|propertySources', rec: 'Restrict Spring Boot Actuator management endpoints.', cwe: 'CWE-200' },
  { id: 'CP-NUC-ACTUATOR-HEAP', type: 'probe', method: 'HEAD', path: '/actuator/heapdump', severity: 'critical', title: 'Spring Boot /actuator/heapdump reachable', rec: 'Disable public heapdump actuator endpoint immediately.', cwe: 'CWE-200', expectNonHtml: true },
  { id: 'CP-NUC-ACTUATOR-MAPPINGS', type: 'probe', method: 'GET', path: '/actuator/mappings', severity: 'medium', title: 'Spring Boot /actuator/mappings route map exposed', bodyMatch: 'dispatcherServlets', rec: 'Restrict actuator endpoints to internal network.', cwe: 'CWE-200' },
  { id: 'CP-NUC-SERVER-STATUS', type: 'probe', method: 'GET', path: '/server-status', severity: 'medium', title: 'Apache mod_status diagnostics publicly reachable', bodyMatch: 'Apache Server Status', rec: 'Restrict /server-status to localhost.', cwe: 'CWE-200' },
  { id: 'CP-NUC-DEBUG-VARS', type: 'probe', method: 'GET', path: '/debug/vars', severity: 'medium', title: 'Go expvar /debug/vars diagnostics exposed', bodyMatch: 'memstats|cmdline', rec: 'Never expose net/http/pprof or expvar on public listeners.', cwe: 'CWE-200' },
  { id: 'CP-NUC-DEBUG-PPROF', type: 'probe', method: 'HEAD', path: '/debug/pprof/', severity: 'high', title: 'Go pprof profiler publicly exposed', rec: 'Bind pprof mux exclusively to loopback.', cwe: 'CWE-200', expectNonHtml: true },
  { id: 'CP-NUC-GRAPHQL-GET', type: 'probe', method: 'GET', path: '/graphql?query=%7B__schema%7BqueryType%7Bname%7D%7D%7D', severity: 'medium', title: 'GraphQL Introspection enabled publicly', bodyMatch: '__schema|queryType', rec: 'Disable GraphQL introspection in production environments.', cwe: 'CWE-200' },
  { id: 'CP-NUC-SWAGGER-JSON', type: 'probe', method: 'GET', path: '/swagger.json', severity: 'low', title: 'Public OpenAPI/Swagger schema (/swagger.json)', bodyMatch: '"swagger"|"openapi"', rec: 'Verify internal API specs require authentication if unintended.', cwe: 'CWE-200' },
  { id: 'CP-NUC-OPENAPI-JSON', type: 'probe', method: 'GET', path: '/openapi.json', severity: 'low', title: 'Public OpenAPI specification (/openapi.json)', bodyMatch: '"openapi"', rec: 'Confirm public exposure of OpenAPI spec is intentional.', cwe: 'CWE-200' },
  { id: 'CP-NUC-PACKAGE-JSON', type: 'probe', method: 'GET', path: '/package.json', severity: 'low', title: 'Root package.json served over HTTP', bodyMatch: '"dependencies"|"devDependencies"', rec: 'Avoid serving build manifests from public static root.', cwe: 'CWE-200' },
  { id: 'CP-NUC-COMPOSER-JSON', type: 'probe', method: 'GET', path: '/composer.json', severity: 'low', title: 'Root composer.json served over HTTP', bodyMatch: '"require"', rec: 'Serve only public assets from DocumentRoot.', cwe: 'CWE-200' },
  { id: 'CP-NUC-NPMRC', type: 'probe', method: 'GET', path: '/.npmrc', severity: 'critical', title: 'Exposed .npmrc token config', bodyMatch: '_authToken|registry=', rec: 'Remove .npmrc from static hosting and rotate npm tokens.', cwe: 'CWE-538', expectNonHtml: true },
  { id: 'CP-NUC-SOURCEMAP', type: 'probe', method: 'HEAD', path: '/main.js.map', severity: 'low', title: 'Production JavaScript source map exposed (/main.js.map)', rec: 'Keep .js.map files private or uploaded strictly to error trackers.', cwe: 'CWE-540', expectNonHtml: true },
  { id: 'CP-NUC-WP-JSON', type: 'probe', method: 'GET', path: '/wp-json/wp/v2/users', severity: 'low', title: 'WordPress REST API user enumeration enabled', bodyMatch: '"slug"|"avatar_urls"', rec: 'Disable public REST user listing if unintended.', cwe: 'CWE-200' },
  { id: 'CP-NUC-WEB-CONFIG', type: 'probe', method: 'GET', path: '/web.config', severity: 'medium', title: 'Exposed IIS web.config XML file', bodyMatch: '<configuration', rec: 'Deny direct HTTP retrieval of web.config.', cwe: 'CWE-538' },
  { id: 'CP-NUC-CONFIG-JSON', type: 'probe', method: 'GET', path: '/config.json', severity: 'low', title: 'Public config.json file reachable', bodyMatch: '(?:endpoint|apiKey|clientId)', rec: 'Ensure config.json holds zero sensitive secrets.', cwe: 'CWE-200' },
  { id: 'CP-NUC-METRICS', type: 'probe', method: 'GET', path: '/metrics', severity: 'medium', title: 'Prometheus /metrics endpoint publicly reachable', bodyMatch: '# HELP |process_cpu_seconds_total', rec: 'Protect /metrics behind internal scrape auth.', cwe: 'CWE-200' },

  // Passive HTTP header inspection rules (zero extra HTTP calls)
  { id: 'CP-NUC-HDR-SERVER-LEAK', type: 'header', header: 'server', pattern: '(?:Apache\\/\\d|nginx\\/\\d|PHP\\/\\d|Microsoft-IIS\\/\\d|Express)', severity: 'low', title: 'Web server software & exact version disclosed in Server header', rec: 'Strip detailed version tokens from the Server response header.', cwe: 'CWE-200' },
  { id: 'CP-NUC-HDR-XPOWEREDBY', type: 'header', header: 'x-powered-by', pattern: '.+', severity: 'low', title: 'Runtime stack disclosed via X-Powered-By header', rec: 'Disable X-Powered-By (e.g., `app.disable("x-powered-by")`).', cwe: 'CWE-200' },
  { id: 'CP-NUC-HDR-XASPNET', type: 'header', header: 'x-aspnet-version', pattern: '.+', severity: 'low', title: 'Framework version disclosed via X-AspNet-Version header', rec: 'Suppress X-AspNet-Version in production.', cwe: 'CWE-200' },
  { id: 'CP-NUC-HDR-CSP-UNSAFE-EVAL', type: 'header', header: 'content-security-policy', pattern: "unsafe-eval", severity: 'medium', title: 'CSP permits `unsafe-eval` script execution', rec: 'Remove `unsafe-eval` from Content-Security-Policy.', cwe: 'CWE-693' },
  { id: 'CP-NUC-HDR-CSP-UNSAFE-INLINE', type: 'header', header: 'content-security-policy', pattern: "script-src[^;]*'unsafe-inline'", severity: 'medium', title: 'CSP `script-src` allows `unsafe-inline` execution', rec: 'Adopt strict nonces or SHA-256 hashes instead of `unsafe-inline`.', cwe: 'CWE-693' },
  { id: 'CP-NUC-HDR-CSP-WILDCARD', type: 'header', header: 'content-security-policy', pattern: "script-src[^;]*\\*", severity: 'high', title: 'CSP `script-src` includes wildcard (`*`) origin', rec: 'Restrict script-src to explicit trusted origins or `\'self\'`.', cwe: 'CWE-693' },
  { id: 'CP-NUC-HDR-HSTS-WEAK', type: 'header', header: 'strict-transport-security', pattern: 'max-age=(?:0|[1-9]\\d{0,4})(?:$|;|\\s)', severity: 'low', title: 'HSTS max-age shorter than recommended 1 year (31536000s)', rec: 'Set Strict-Transport-Security `max-age=31536000; includeSubDomains`.', cwe: 'CWE-319' },
  { id: 'CP-NUC-HDR-XCTO-WRONG', type: 'header', header: 'x-content-type-options', pattern: '^(?!nosniff$).+', severity: 'low', title: 'Non-standard X-Content-Type-Options value', rec: 'Set `X-Content-Type-Options: nosniff`.', cwe: 'CWE-693' },
  { id: 'CP-NUC-HDR-ACAO-NULL', type: 'header', header: 'access-control-allow-origin', pattern: '^null$', severity: 'high', title: 'Dangerous `Access-Control-Allow-Origin: null` policy', rec: 'Never allow `null` origin (exploitable from sandboxed iframes).', cwe: 'CWE-942' },
  { id: 'CP-NUC-HDR-TIMING-ACAO', type: 'header', header: 'timing-allow-origin', pattern: '^\\*$', severity: 'low', title: 'Wildcard Timing-Allow-Origin header exposes high-res resource timing', rec: 'Restrict Timing-Allow-Origin if cross-origin timing privacy matters.', cwe: 'CWE-200' },

  // Passive HTML body inspection rules (zero extra HTTP calls)
  { id: 'CP-NUC-HTML-DIRLIST', type: 'html', pattern: '<title>\\s*Index of /[^<]*</title>', severity: 'medium', title: 'Web directory listing enabled (`Index of /`)', rec: 'Disable autoindex / directory browsing on web server.', cwe: 'CWE-548' },
  { id: 'CP-NUC-HTML-STACKTRACE-NODE', type: 'html', pattern: '(?:ReferenceError|TypeError|SyntaxError):[^<\\n]{3,120}\\n\\s+at\\s+[^<\\n]+:\\d+:\\d+', severity: 'medium', title: 'Raw Node.js stack trace rendered in HTTP response', rec: 'Disable detailed stack traces in production error handlers.', cwe: 'CWE-209' },
  { id: 'CP-NUC-HTML-STACKTRACE-PYTHON', type: 'html', pattern: 'Traceback \\(most recent call last\\):[\\s\\S]{0,300}File "', severity: 'medium', title: 'Raw Python traceback rendered in HTTP response', rec: 'Disable Flask/Django DEBUG mode in production.', cwe: 'CWE-209' },
  { id: 'CP-NUC-HTML-SQL-ERROR', type: 'html', pattern: '(?:SQLSTATE\\[\\w+\\]|PG::\\w+Error|You have an error in your SQL syntax|ORA-\\d{5})', severity: 'high', title: 'Database SQL error message reflected in HTTP response', rec: 'Catch database exceptions and render generic error responses.', cwe: 'CWE-209' },
  { id: 'CP-NUC-HTML-NEXT-DEV', type: 'html', pattern: '"buildId":"development"|__NEXT_DATA__[^>]*development', severity: 'low', title: 'Framework running in development mode in live response', rec: 'Deploy compiled production builds.', cwe: 'CWE-489' },
  { id: 'CP-NUC-HTML-MIXED-CONTENT', type: 'html', pattern: '<(?:script|iframe|link)[^>]+(?:src|href)=["\']http://(?!localhost|127\\.0\\.0\\.1)', severity: 'medium', title: 'Insecure HTTP asset loaded inside HTML page (Mixed Content risk)', rec: 'Load external scripts, stylesheets, and frames strictly over HTTPS.', cwe: 'CWE-319' },
  { id: 'CP-NUC-HTML-MISSING-SRI', type: 'html', pattern: '<script[^>]+src=["\']https://(?:cdn\\.jsdelivr|unpkg\\.com|cdnjs\\.cloudflare\\.com)[^"\']+["\'](?![^>]*\\bintegrity=)', severity: 'medium', title: 'Third-party CDN <script> loaded without Subresource Integrity (`integrity`)', rec: 'Add `integrity="sha384-..."` and `crossorigin="anonymous"` on external CDN scripts.', cwe: 'CWE-353' },
  { id: 'CP-NUC-HTML-TABNABBING', type: 'html', pattern: '<a[^>]+target=["\']_blank["\'](?![^>]*\\brel=["\'][^"\']*(?:noopener|noreferrer))', severity: 'low', title: 'External link uses `target="_blank"` without `rel="noopener noreferrer"`', rec: 'Include `rel="noopener noreferrer"` alongside `target="_blank"`.', cwe: 'CWE-1022' },
  { id: 'CP-NUC-HTML-FORM-HTTP', type: 'html', pattern: '<form[^>]+action=["\']http://(?!localhost|127\\.0\\.0\\.1)', severity: 'high', title: 'HTML form submits data over unencrypted `http://`', rec: 'Upgrade form submission action URLs to `https://`.', cwe: 'CWE-319' },
  { id: 'CP-NUC-HTML-PASSWORD-AUTOCOMPLETE', type: 'html', pattern: '<input[^>]+type=["\']password["\'](?![^>]*autocomplete=)', severity: 'low', title: 'Password input field omits explicit `autocomplete` attribute', rec: 'Specify `autocomplete="current-password"` or `autocomplete="new-password"`.', cwe: 'CWE-522' },
  { id: 'CP-NUC-HTML-INLINE-SECRET', type: 'html', pattern: '\\b(?:AIza[0-9A-Za-z\\-_]{35}|sk_live_[0-9A-Za-z]{24,}|ghp_[0-9A-Za-z]{36})\\b', severity: 'critical', title: 'Live secret token exposed directly in client HTML bundle', rec: 'Remove private API keys from frontend HTML/JS bundles and rotate immediately.', cwe: 'CWE-798' },
  { id: 'CP-NUC-HTML-SOURCEMAP-TAG', type: 'html', pattern: 'sourceMappingURL=[A-Za-z0-9_./-]+\\.map', severity: 'low', title: 'HTML inline script embeds sourceMappingURL pointer', rec: 'Strip public source map comments in production builds.', cwe: 'CWE-540' },
  { id: 'CP-NUC-HTML-DEBUG-COMMENT', type: 'html', pattern: '<!--[^>]*(?:TODO:|FIXME:|password\\s*=|secret\\s*=)[^>]*-->', severity: 'low', title: 'Sensitive developer HTML comment left in served markup', rec: 'Strip debug comments before serving production HTML.', cwe: 'CWE-615' },
  { id: 'CP-NUC-HTML-IFRAME-UNSANDBOXED', type: 'html', pattern: '<iframe[^>]+src=["\']https?://(?![^>]*\\bsandbox\\b)', severity: 'low', title: 'External <iframe> embedded without `sandbox` attribute', rec: 'Apply least-privilege `sandbox="..."` permissions to third-party iframes.', cwe: 'CWE-1021' },
  { id: 'CP-NUC-HTML-DOCWRITE', type: 'html', pattern: 'document\\.write\\s*\\(', severity: 'medium', title: 'Client markup invokes `document.write(...)` DOM sink', rec: 'Replace `document.write` with safe DOM APIs (`createElement`/`textContent`).', cwe: 'CWE-79' },
  { id: 'CP-NUC-HTML-EVAL-INLINE', type: 'html', pattern: '<script[^>]*>[\\s\\S]{0,600}\\b(?:eval|new Function)\\s*\\(', severity: 'medium', title: 'Inline page script uses dynamic `eval()` / `Function()`', rec: 'Eliminate dynamic JS evaluation in inline scripts.', cwe: 'CWE-95' }
];

async function main() {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(
    path.join(dataDir, 'retirejs-repo.json'),
    JSON.stringify(
      {
        schemaVersion: '1.0',
        source: 'retirejs-curated-offline',
        generatedAt: new Date().toISOString(),
        libraries: RETIREJS_LIBRARIES
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(dataDir, 'nuclei-passive-rules.json'),
    JSON.stringify(
      {
        schemaVersion: '1.0',
        source: 'nuclei-passive-read-only',
        generatedAt: new Date().toISOString(),
        rules: NUCLEI_PASSIVE_RULES
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  console.log(
    `Generated offline passive packs: ${RETIREJS_LIBRARIES.length} RetireJS libraries, ${NUCLEI_PASSIVE_RULES.length} passive Nuclei rules.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
