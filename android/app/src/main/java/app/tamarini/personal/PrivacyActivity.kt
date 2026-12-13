package app.tamarini.personal

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** Shown by Health Connect when the user asks why Tamarini wants health data. */
class PrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (20 * resources.displayMetrics.density).toInt()
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad * 2, pad, pad) }
        col.addView(TextView(this).apply {
            text = getString(R.string.hc_privacy_title)
            setTextColor(Color.WHITE); setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f); textDirection = TextView.TEXT_DIRECTION_FIRST_STRONG
        })
        col.addView(TextView(this).apply {
            text = getString(R.string.hc_privacy_body)
            setTextColor(Color.parseColor("#D9D6CF")); setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f); setLineSpacing(0f, 1.35f)
            setPadding(0, pad, 0, pad); textDirection = TextView.TEXT_DIRECTION_FIRST_STRONG
        })
        col.addView(Button(this).apply { text = getString(R.string.hc_privacy_ok); gravity = Gravity.CENTER; setOnClickListener { finish() } })
        setContentView(ScrollView(this).apply { setBackgroundColor(Color.parseColor("#17191E")); addView(col) })
    }
}
