package app.sang.watch.page

import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * What the page uses and a WebView of 2023 doesn't have yet. A browser on a phone keeps itself new, a WebView can be
 * years behind it. It's here and not in the site, so that nobody else has to fetch it.
 */
private const val MISSING = """
if (!Map.groupBy) Map.groupBy = (items, keyOf) => {
  const groups = new Map();
  let i = 0;
  for (const item of items) {
    const key = keyOf(item, i++);
    if (groups.has(key)) groups.get(key).push(item);
    else groups.set(key, [item]);
  }
  return groups;
};
if (!URL.canParse) URL.canParse = (url, base) => {
  try {
    return !!new URL(url, base);
  } catch {
    return false;
  }
};
"""

fun fillIn(web: WebView, origin: String) {
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) WebViewCompat.addDocumentStartJavaScript(web, MISSING, setOf(origin))
}
