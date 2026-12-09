package dev.termove.android

import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo

/** Reveal a form control below the fold on smaller emulator displays. */
internal fun scrollDownTo(label: String, nodes: () -> List<AccessibilityNodeInfo>) {
    repeat(8) {
        val current = nodes()
        if (current.any { it.isVisibleToUser && (it.text?.toString() == label || it.contentDescription?.toString() == label) }) return
        val scroller = current.firstOrNull { node -> node.isScrollable &&
            node.actionList.any { it.id == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD }
        } ?: return
        if (!scroller.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) return
        SystemClock.sleep(300)
    }
}
