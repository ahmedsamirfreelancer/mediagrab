# MediaGrab: audit (16/12, v1.3.19)

Screens captured at 1440, 1024 and 390, in light and dark: the main box, folder popover, settings, batch links, image search, both ad libraries, and the embed bar on TikTok, YouTube, Pinterest and the FB Ad Library. Instagram and Facebook embeds need a logged-in session, which this run doesn't have, so they were checked through the shared bar code.

## Who uses it, and what they need first
| Screen | User | Job | Needs first |
|---|---|---|---|
| Box + downloads | product researcher / content buyer | turn a link or a word into files | the box, focused, and proof the file landed |
| Search window (embed bar) | same, browsing the real site | grab one post, a selection, or a whole channel | one obvious download button and the folder it goes to |
| Ad libraries (FB / TikTok) | ad spy | find winning ads in a country | query + country, then open |
| Settings | everyone, rarely | quality, base folder, logins | see state at a glance; no save step |

## Structural defects (13)
1. Seven nav destinations for a one-box app. Batch links and image search are actions, not places, but sit beside real screens.
2. Two ad libraries are two nav items and two forms that repeat query, chips, country and language.
3. The batch-links modal repeats the main box and brings a second folder system (base + product + auto number).
4. Image search hides in the nav, although paste and drop already work anywhere. The box gives no hint of it.
5. Settings needs Save, while the folder chip applies instantly. Two models.
6. The theme toggle takes a full labelled nav row.
7. The FB Ad Library and TikTok Ads windows wear their own navy toolbar (6 equal buttons, "إغلاق النافذة"), so the popups speak two design languages.
8. The embed bar spends a second 40px row on one button ("اسكرول تلقائي").
9. On Android, nav items for things a phone cannot do (TikTok ads, image search, logins, folder picking) resolve to no-ops.
10. Helper text everywhere: a hint line that repeats the button label, "افتح:" and "بينزّل في:" labels, and paragraph subtitles on the ad forms.
11. Dead DOM: the yt-dlp and update sections live hidden in settings with inline styles. The app version shows nowhere.
12. Native `alert`/`confirm` for stop-all, logout, resume, select and delete, so system dialogs break the look. Delete-from-disk is reachable only by right-click.
13. A toast for every action ("فتحنا…", "بدأنا N تحميل") even though the queue already shows it.

## Visual defects (16)
1. No identity of its own: the generic company blue + navy, and a pastel primary in dark mode.
2. The sidebar eats 208px. The content sits off-centre, with a huge empty canvas under two small cards.
3. Phone: a 7-item bottom bar with 11px labels wrapping to 3 lines.
4. Platform badges weigh the same as every other button. The selected state is barely tinted.
5. Queue rows: a blank grey square instead of a thumbnail, no platform, and status, percent and "ETA" (English) all repeated.
6. The empty state ("مفيش تحميلات دلوقتي") gives no next step.
7. Dark mode has two unrelated darks (warm page, navy sidebar).
8. The embed bar falls back from Plex inside remote sites, at 12–13px. Its disabled primary sits at .45 opacity.
9. The per-post button carries a heavy black shadow. Its done-green differs from the ad library's done-green.
10. 22 ad chips in three rows dominate the ad form.
11. Settings: "رجّع الافتراضي" competes with Save, and login status is stacked under the name.
12. Arabic-Indic digits (١، ٢، ٣) in the batch placeholder, against Latin digits everywhere else. `toLocaleString()` follows the locale.
13. Toasts land top-left and can cover the box.
14. Registers mix: "ماكملش", "أُلغي", "تم تخطّى".
15. The megaphone icon is reused for two different items.
16. Modals all share one heavy header/footer frame, even for a 1-field dialog.
