package dev.termove.android.ui

import android.content.ClipboardManager
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.text.InputType
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import com.termux.terminal.TerminalEmulator
import com.termux.terminal.TerminalOutput
import com.termux.terminal.TerminalSessionClient
import com.termux.view.TerminalRenderer
import kotlin.math.roundToInt

internal fun shouldPreviewRelayImeText(value: String): Boolean {
    if (value.isEmpty() || value == "\n" || value == "\r") return false
    return value.indexOf('\n') >= 0 || value.indexOf('\r') >= 0
}

private val relayAnsiEscapePattern =
    Regex(
        "\u001B\\][^\u0007\u001B]*(?:\u0007|\u001B\\\\)|" +
            "(?:\u001B\\[|\u009B)[0-?]*[ -/]*[@-~]|" +
            "\u001B[@-Z\\\\-_]|" +
            "\u001B|" +
            "[\\u0080-\\u009F]"
    )

internal fun sanitizeRelayPasteFallback(text: String): String =
    text.replace(relayAnsiEscapePattern, "").replace(Regex("\r?\n"), "\r")

/** Draw the host's complete VT frames with the same renderer used by local Termove terminals. */
internal class RelayTerminal(context: Context, client: TerminalSessionClient) : View(context) {
    private val renderer =
        TerminalRenderer(
            (13 * resources.displayMetrics.scaledDensity).roundToInt(),
            Typeface.MONOSPACE,
        )
    private var pasteBuffer: StringBuilder? = null
    private val output =
        object : TerminalOutput() {
            override fun write(data: ByteArray, offset: Int, count: Int) {
                pasteBuffer?.append(String(data, offset, count, Charsets.UTF_8))
            }

            override fun titleChanged(oldTitle: String?, newTitle: String?) = Unit

            override fun onCopyTextToClipboard(text: String?) = Unit

            override fun onPasteTextFromClipboard() {
                requestClipboardPaste()
            }

            override fun onBell() = Unit

            override fun onColorsChanged() = Unit
        }
    private val emulator =
        TerminalEmulator(
            output,
            80,
            24,
            renderer.fontWidth.toInt(),
            renderer.fontLineSpacing,
            100,
            client,
        )
    var input: (String) -> Unit = {}
    var pastePreview: (String) -> Unit = {}
    var resized: (Int, Int) -> Unit = { _, _ -> }
    private var lastFrame: String? = null
    private var needsFrameRefresh = false

    init {
        isClickable = true
        isFocusable = true
        isFocusableInTouchMode = true
        contentDescription = "远端终端画面"
    }

    fun requestClipboardPaste(): Boolean {
        val clip = context.getSystemService(ClipboardManager::class.java)?.primaryClip
        val text = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()
        if (!text.isNullOrEmpty()) {
            pastePreview(text)
            return true
        }
        return false
    }

    fun paste(text: String) {
        if (text.isEmpty()) return
        val buffer = StringBuilder()
        pasteBuffer = buffer
        try {
            emulator.paste(text)
        } finally {
            pasteBuffer = null
        }
        if (buffer.isNotEmpty()) {
            input(buffer.toString())
        }
    }

    fun arrowSequence(direction: Char): String =
        if (emulator.isCursorKeysApplicationMode) "\u001bO$direction" else "\u001b[$direction"

    fun frame(value: String) {
        if (value != lastFrame || (needsFrameRefresh && value.isNotEmpty())) {
            lastFrame = value
            needsFrameRefresh = false
            val data = value.toByteArray(Charsets.UTF_8)
            emulator.append(data, data.size)
            invalidate()
        }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        val cols = (w / renderer.fontWidth).toInt().coerceIn(2, 320)
        val rows = (h / renderer.fontLineSpacing).coerceIn(2, 160)
        emulator.resize(
            cols,
            rows,
            renderer.fontWidth.toInt().coerceAtLeast(1),
            renderer.fontLineSpacing,
        )
        needsFrameRefresh = true
        resized(cols, rows)
    }

    override fun onDraw(canvas: Canvas) {
        canvas.drawColor(Color.BLACK)
        renderer.render(emulator, canvas, 0, -1, -1, -1, -1)
    }

    override fun performClick(): Boolean {
        super.performClick()
        requestFocus()
        context.getSystemService(InputMethodManager::class.java).showSoftInput(this, InputMethodManager.SHOW_IMPLICIT)
        return true
    }

    override fun onCheckIsTextEditor() = true

    override fun onCreateInputConnection(editor: EditorInfo): InputConnection {
        editor.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        editor.imeOptions = EditorInfo.IME_FLAG_NO_EXTRACT_UI or EditorInfo.IME_FLAG_NO_FULLSCREEN
        return object : BaseInputConnection(this, true) {
            private fun flushEditable() {
                val content = editable ?: return
                val value = content.toString()
                content.clear()
                if (value.isEmpty()) return
                if (shouldPreviewRelayImeText(value)) {
                    pastePreview(value)
                } else {
                    input(value.replace('\n', '\r'))
                }
            }

            override fun finishComposingText(): Boolean {
                super.finishComposingText()
                flushEditable()
                return true
            }

            override fun commitText(text: CharSequence?, newCursorPosition: Int): Boolean {
                super.commitText(text, newCursorPosition)
                flushEditable()
                return true
            }

            override fun performContextMenuAction(id: Int): Boolean {
                if (id == android.R.id.paste || id == android.R.id.pasteAsPlainText) {
                    return requestClipboardPaste()
                }
                return super.performContextMenuAction(id)
            }

            override fun deleteSurroundingText(beforeLength: Int, afterLength: Int): Boolean {
                val content = editable
                if (!content.isNullOrEmpty()) {
                    return super.deleteSurroundingText(beforeLength, afterLength)
                }
                repeat(beforeLength.coerceIn(0, 256)) { input("\u007f") }
                return true
            }

            override fun sendKeyEvent(event: KeyEvent): Boolean =
                event.action != KeyEvent.ACTION_DOWN || this@RelayTerminal.onKeyDown(event.keyCode, event)
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_PASTE) {
            return requestClipboardPaste()
        }
        val special =
            when (keyCode) {
                KeyEvent.KEYCODE_ENTER -> "\r"
                KeyEvent.KEYCODE_DEL -> "\u007f"
                KeyEvent.KEYCODE_TAB -> "\t"
                KeyEvent.KEYCODE_ESCAPE -> "\u001b"
                KeyEvent.KEYCODE_DPAD_UP -> arrowSequence('A')
                KeyEvent.KEYCODE_DPAD_DOWN -> arrowSequence('B')
                KeyEvent.KEYCODE_DPAD_RIGHT -> arrowSequence('C')
                KeyEvent.KEYCODE_DPAD_LEFT -> arrowSequence('D')
                else -> null
            }
        if (special != null) {
            input(special)
            return true
        }
        if (event.isCtrlPressed && keyCode in KeyEvent.KEYCODE_A..KeyEvent.KEYCODE_Z) {
            input((keyCode - KeyEvent.KEYCODE_A + 1).toChar().toString())
            return true
        }
        if (event.unicodeChar > 0) {
            input(String(Character.toChars(event.unicodeChar)))
            return true
        }
        return super.onKeyDown(keyCode, event)
    }
}
