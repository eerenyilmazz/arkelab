// @ts-check
// Built-in, model-free feature and transform packages.

const FEATURE_VERSION = "1.0.0";
const EDITORCONFIG = "root = true\n\n[*]\ncharset = utf-8\nend_of_line = lf\ninsert_final_newline = true\nindent_style = space\nindent_size = 2\n";
const HTML_ROOT = /^\s*(?:<!doctype html>\s*)?<html\b/i;

/** Sets lang="en" on the html tag, replacing an existing lang. @param {string} content */
function withEnglishLang(content) {
  if (!HTML_ROOT.test(content)) throw Error("No supported HTML root tag found");
  return content.replace(/<html\b[^>]*>/i, (tag) =>
    /\slang\s*=/i.test(tag) ? tag.replace(/\slang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, ' lang="en"') : tag.replace(/>$/, ' lang="en">'),
  );
}

module.exports = { FEATURE_VERSION, EDITORCONFIG, withEnglishLang };
