package dev.termove.android.files

/** Small offline Markdown reader; raw HTML is escaped, never executed. */
object MarkdownPreview {
    private fun escape(text: String) = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
    private val inlineCode = Regex("`([^`]+)`")
    private val links = Regex("""!?\[([^]]*)]\(([^)]+)\)""")

    private fun prose(text: String): String {
        val escaped = escape(text)
            .replace(Regex("""\*\*([^*]+)\*\*"""), "<strong>$1</strong>")
            .replace(Regex("""\*([^*]+)\*"""), "<em>$1</em>")
        return links.replace(escaped) { match ->
            val label = match.groupValues[1]
            val target = match.groupValues[2]
            if (target.startsWith("https://", true) || target.startsWith("http://", true))
                "<a href=\"$target\">$label</a>" else label
        }
    }

    private fun inline(text: String) = buildString {
        var offset = 0
        inlineCode.findAll(text).forEach { code ->
            append(prose(text.substring(offset, code.range.first)))
            append("<code>" + escape(code.groupValues[1]) + "</code>")
            offset = code.range.last + 1
        }
        append(prose(text.substring(offset)))
    }

    fun html(text: String): String = buildString {
        append("<html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{font:17px sans-serif;line-height:1.6;padding:16px;color:#e6e8ed;background:#101216;overflow-wrap:anywhere}pre,code{background:#181b21;white-space:pre-wrap}blockquote{border-left:4px solid #565d6b;padding-left:12px}table{border-collapse:collapse}td{border:1px solid #30343d;padding:6px}</style></head><body>")
        append(fragment(text))
        append("</body></html>")
    }

    fun fragment(text: String): String = buildString {
        var code = false; var table = false
        text.lines().forEach { line ->
            if (line.trimStart().startsWith("```")) {
                if (table) { append("</table>"); table = false }
                append(if (code) "</code></pre>" else "<pre><code>"); code = !code
            } else if (code) append(escape(line) + "\n")
            else {
                val row = line.trim().startsWith('|') && line.trim().endsWith('|')
                if (table && !row) { append("</table>"); table = false }
                if (row) {
                    if (!table) { append("<table>"); table = true }
                    if (!line.matches(Regex("[| :\\-]+"))) append("<tr>" + line.trim().trim('|').split('|').joinToString("") { "<td>${inline(it.trim())}</td>" } + "</tr>")
                } else {
                    val heading = Regex("^(#{1,6}) +(.+)$").matchEntire(line)
                    when {
                        heading != null -> { val n = heading.groupValues[1].length; append("<h$n>${inline(heading.groupValues[2])}</h$n>") }
                        line.startsWith("> ") -> append("<blockquote>${inline(line.drop(2))}</blockquote>")
                        line.matches(Regex("^[-*_]{3,}$")) -> append("<hr>")
                        line.matches(Regex("^\\s*[-*+] .*")) -> append("<div>• ${inline(line.trim().drop(2))}</div>")
                        else -> append("<div>${inline(line).ifEmpty { "<br>" }}</div>")
                    }
                }
            }
        }
        if (code) append("</code></pre>")
        if (table) append("</table>")
    }
}
