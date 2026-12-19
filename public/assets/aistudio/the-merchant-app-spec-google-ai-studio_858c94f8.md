# The Merchant - app spec for Google AI Studio

Build a web app from this spec. Use it as the full brief. It describes what each screen contains, what data it shows, and what each action does. Choose the visual style yourself. Keep these 8 screens and their behaviour.

## App
- Name: The Merchant.
- Shop: SEDIBA SPAR EXPRESS.
- Type: stock and expiry tracker for one shop.
- Users and roles: owner, manager, staff.
- Units: items counted per product row.

## Shared rules
- A product row has: photo, name, size, barcode, category, supplier, quantity, price, expiry date, days left.
- Expiry colours: red at 2 days or less, orange at 7 days or less, normal colour otherwise.
- Every screen has a search that jumps to any product, tab or action.
- Each screen has one primary button. All other buttons are secondary.
- Every screen handles 4 states: loading, empty, error, normal.

## Screen 1: Today
Purpose: the day at a glance.

Shows:
- KPI cards: items expiring in 2 days, items expiring in 7 days, out of stock lines, waste value this week.
- 14-day expiry bar graph: one bar per day. Red for 2 days or less. Orange for 7 days or less.
- Task list: mark down, bin, reorder, check delivery.

Actions: open a task, jump to the product, start a scan.
Empty state text: "No expiry risk in the next 14 days".

## Screen 2: Stock
Purpose: all products.

Shows: a card list on a phone, and a table on wide screens. Use the product row fields. Sort by days left first.
Controls: search, filter chips (all, expiring, out, low, category), sort.
Actions: open a product detail sheet; edit quantity; edit price; mark down; bin with a waste reason; add a new product.
Scan rules: a scan of an existing barcode opens product details with Merge or Add. A new barcode opens the Add screen with the barcode filled in.

## Screen 3: Add
Purpose: add a product fast.

Fields: photo (camera), name, barcode, size, category, supplier, quantity, price, expiry date.
- Category and size are dropdowns from Settings. Each has "Other" with free text.
- A photo of the label can fill name, size, expiry, barcode and photo in under 20 seconds. The expiry date must stay editable before save.
- Scan fills the barcode.

Actions: Save, Scan, Photo, Cancel.
Validation: name, quantity and expiry are required.

## Screen 4: Planogram
Purpose: show where stock sits in each fridge.

Shows: one card per fridge, with sizes down the side. Tap a fridge to open its size x type grid. Each cell shows a product or is empty.
Actions: drag a product to a cell; tap a cell for details; remove a product.
Rules: a missing placement shows an empty cell. Never invent products.

## Screen 5: Report
Purpose: numbers for the owner.

Shows:
- KPIs: stock value, markdown savings, waste value, items binned, slowest sellers, expiries this week.
- Charts: stock value by category, bins over time, expiry forecast by week, slowest sellers. Use a bar chart when there are more than 5 slices.
- Waste list with reasons.

Actions: change the period (7, 30 or 90 days); export.
Rules: the charts must be readable in dark and light themes.

## Screen 6: Progress
Purpose: show the build and shop missions.

Shows: missions with milestones. Each milestone has a status (done, doing, waiting) and a completion count. The progress bar animates to the new value.
Actions: open a milestone for notes.
Source: the project milestone list, saved with the app.

## Screen 7: Team
Purpose: show who can use the app.

Shows: staff list with name, role, contact, last active.
Actions (owner only): invite a staff member, change a role, remove a member. A manager can view only. Staff see only their own card.
Invite flow: the owner makes a one-time invite code. The staff member signs in and accepts it.
Rules: block public sign-up. An invite expires after one use.

## Screen 8: Settings
Purpose: all choices in one place, grouped.

Groups:
- Appearance: theme (dark, light, system), Motion (system, on, off), Sound (on, off).
- Account: change password, sign out.
- Shop: category list and size list. Both are editable and both are used by Add.
- Notifications: daily email on or off, and the time.
- Connections: Telegram one-time code.
- About: version, demo mode badge.

Rules: a change takes effect at once. There is no save button.

## Data model (one shop)
| Table | Fields |
| --- | --- |
| store | id, name |
| profile | id, name, email, role (owner, manager, staff), store_id |
| product | id, name, size, category, barcode, supplier, quantity, price, expiry_date, photo_url, store_id |
| product_event | id, product_id, type (add, edit, markdown, bin, check), qty, value, reason, who, when |
| team_invite | id, email, role, code, used_at, store_id |
| waste_event | product_id, qty, reason (expired, damaged, theft, returned, other), value, who, when |
| order_draft | supplier, lines, status, date |
| delivery | supplier, lines, checked_by, status, date |
| handover_note | shift, text, open_tasks, who, when |
| season_plan | name, dates, category, expected_lift |

## Optional future screens
Waste reasons, order drafts, delivery checks, label printing, shift handover, training mode, seasonal planning, forecast charts.
