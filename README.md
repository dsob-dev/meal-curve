# Meal Curve

Compares meals with glucose on an iPhone, without the App Store. It is a plain web page that sits on the home screen like an app.

For tracking only, not for diagnosis or treatment decisions.

## What is real and what is simulated

| | With a Claude key | Demo |
|---|---|---|
| Carbs, sugar, protein, fat and glycemic load from a photo, label or note | Claude estimates | fixed, made up |
| Glucose values from a Libre screenshot | Claude reads, you can correct | fixed, made up |
| Calories per meal and day (from carbs, protein and fat), rise, peak, 1 h and 2 h values, overview | calculated on the phone | same calculation |
| "So what" for a meal, a day, or everything so far | Claude writes | simple sample sentences |

The demo needs no key and sends nothing.

It runs on a real iPhone with a real key. **Not yet compared:** the values Claude reads off real Libre screenshots. Start with two or three and compare them closely.

## Put it on an iPhone

1. Open the page in Safari on the iPhone. Tap Share, then Add to Home Screen.
2. Open it from the home screen. In Settings, paste the Claude key once. The app then asks Claude one question and says whether it works.

Do step 2 in the home screen app, not in Safari. An iPhone keeps their data apart.

The page is this folder, served as it is by GitHub Pages. The code contains no key and no data. A change pushed to `main` is online a minute or two later. The app picks it up when it starts, or when it is opened again after half an hour or more. What is saved on the phone stays as it is.

## Claude key and cost

- The app needs an API key from [platform.claude.com](https://platform.claude.com/keys/api-keys). A Claude login is not needed on the phone.
- The API is billed separately from a Claude subscription. Max, Ultra and Team plans include [monthly API credits](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers) that can cover it. Otherwise, buy credits, from $5.
- Rough estimate for four meals and two screenshots a day: $10 to $25 a month with Opus, half of that with Sonnet. Settings shows what has been used.
- Set a [monthly spend limit](https://platform.claude.com/spending/spend-limits) there.
- If a safety filter stops a harmless request by mistake, another Claude model answers instead. This is switched on for Opus and Sonnet. Opus 5.6 requires that Anthropic keeps requests for 30 days.

## Where the data is

On the phone only. For an analysis, the photo or screenshot, the note and the numbers go to Claude. Deleting the app icon deletes the data, so use Settings > Save a backup now and then.

## Good to know

- Slide to the peak in the Libre app before taking the screenshot. The exact number is then in the picture.
- Values from a screenshot count as soon as Claude has read them. To compare or correct them, tap the link below the curve of the day. If values look impossible, for example because of a wrong unit, they wait until you save them.
- A Libre screenshot works without a meal and can carry a note, for example about the night. The note is listed on the day the curve ends. A picture without a curve, such as a weekly average, is kept as a picture.
- A so-what for a meal comes by itself once the curve covers about two hours after it. The notes go into every so-what.
- Without internet, take the photo with the camera and add it later. The time comes from the photo.

## Second app: Esstagebuch

`esstagebuch/` is a food diary without glucose, in German, for an Android phone. It is a separate app at its own address, `…/esstagebuch/`, with its own data, key and icon. A change in one of the two apps does not touch the other.

- Photo, label or note in, calories, carbs, sugar, protein, fat, alcohol and glycemic load out, for each meal. Calories and nutrients also for each day and on average.
- To install it: open the address in Chrome, then menu (⋮) > Add to Home screen > Install. Paste the Claude key in the settings (Einstellungen).
- Newer Android phones do not offer the camera when a photo is chosen. That is why there is one button for the camera and one for the gallery.
- `npm test` runs the tests of both apps.

## Run and test

```bash
npm start
```

Then open http://localhost:8000. Nothing has to be installed, only Python 3 and Node 22 are used.

```bash
npm test
```

## Expand it

| To do | Where |
|---|---|
| Track another measure, such as fibre | one line in `MEASURES` in `js/calc.js` |
| Change what Claude is asked | `js/claude.js`, and raise the number in `PROMPTS` |
| Change the saved format | raise `VERSION` in `js/store.js` and add a step to `UPGRADES` |
| Import exact values from LibreView (CSV) instead of screenshots | save them as a `shot` without a photo plus `readings`, like `fill` in `js/demo.js` |
| Change a screen | `js/app.js`, colours in `css/app.css` |

What keeps old entries usable:

- Photos, screenshots, times and notes are saved as entered, before anything is analysed.
- Every estimate, reading, correction and so-what is a new record with its model, prompt version and date. Nothing is overwritten, so old meals can be analysed again with a better model.
- A backup is a text file with one JSON entry per line, pictures included. Old backups are brought up to the current format when they are restored.
