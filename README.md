# RSS Print & Markup

Simple office printing, scanning, copying, and PDF markup for **Rise Specialised Services**.

Staff use the website. An office PC on the same Wi-Fi as the Brother MFC-J6740DW runs the **RSS Office Printer Bridge**.

## What staff can do

- Print a PDF to the office Brother with Colour / Black & White, 1-Sided / 2-Sided, A4 / A3, and Copies
- Scan at 300 DPI from the glass or the top feeder
- Make a copy
- Mark up a PDF with highlight, arrow, red box, text note, and white-out
- Keep every file as `Document Name - DD-MM-YYYY - RevN.pdf` using Perth time

## Local run

```bash
npm install
npm run dev
```

The local preview uses a simulated viewer. The published app uses Grok Bot sign-in.

## Office bridge

Download the bridge from **History & Setup**, unzip the uniquely named zip, and double-click `Install-RSS-Printer-Bridge.bat`. The download already includes the website address, printer IP, and this PC's pairing. This PC needs Node.js 18 or newer. The setup window stays open and prints **CONNECTED & RUNNING**, or the exact error. Each install goes into a new `%LOCALAPPDATA%\RSS-Printer-Bridge-App\Rev11-<timestamp>` folder. Logs are written to `install.log` and `bridge.log` in that folder. If the website stays Private, paste the Grok Build App API Key in History & Setup before downloading the bridge. Setup then uses that key, and if the website still asks for sign-in it explains that the key is needed and opens the app settings page.

Optional extras:

- `RESEND_API_KEY` and `EMAIL_FROM` for Email to Myself
- `MONDAY_API_TOKEN` for Save to Monday.com
