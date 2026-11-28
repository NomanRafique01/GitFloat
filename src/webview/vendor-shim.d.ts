/**
 * Minimal ambient types for the webview build (the vendor compiled against @types/node,
 * which is deliberately excluded from this project via `"types": []`).
 */
declare namespace NodeJS {
	type Timer = number; // DOM lib setTimeout() return type
}
