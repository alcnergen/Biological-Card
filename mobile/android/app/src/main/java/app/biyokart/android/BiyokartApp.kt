package app.biyokart.android

import android.app.Application

class BiyokartApp : Application() {
    override fun onCreate() {
        super.onCreate()
        if (Prefs(this).token != null) SyncManager.schedule(this)
    }
}
