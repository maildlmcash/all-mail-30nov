// Template previews run in sandboxed frames that may not run scripts. Removing the scripts keeps the
// browser console clean and skips work that would be blocked anyway (data blocks such as JSON-LD stay).
export const withoutScripts = (html: string) => html.replace(/<script\b(?![^>]*type="application\/ld\+json")[^>]*>[\s\S]*?<\/script>/gi, '');
