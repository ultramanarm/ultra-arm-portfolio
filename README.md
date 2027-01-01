# Ultra Arm — offline coaching prototype (portfolio demo)

A public source-visible portfolio demonstration extracted from the v0.9 iOS prototype.
The sample coach, athlete names, prices, workout records and transactions
are fictional. No real payment, API, server, client, credential or external
AI provider is connected. Do not enter real health or financial information
in this demo. It uses local demo state, not production account security.

## Try the prototype

Open `Demo.html` in a desktop browser. Pick **Try the client demo** and
a training goal. The bundled browser walkthrough runs without a server and
resets on refresh. It is not synchronized with iOS.

- **Train:** try a normal undated routine or a weekly recurring plan. Create
  a plan, select a day, add target sets and confirm a log. A versioned
  workout assignment preserves earlier targets in historical logs.
- **Food:** try Wonton by sending “I had rice and chicken”, then “150 g”,
  then “100 g”. It asks for missing portions and only logs a meal after
  confirmation. Open History and browse week, day and meal details.
  Only eggs, cooked rice and cooked chicken breast are estimable offline;
  other foods require manual values. Photos/videos are local references and
  are not analyzed. No external model calls.
- **Plan / Sessions:** simulated checkout grants credits; review a slot,
  make a booking, reschedule and cancel. The coach sample can manage
  availability and training assignments, but cannot view private food records.

## Developer checks

```sh
sh Tools/check.sh
python3 Tools/check_jsc.py
```

The first checks the Xcode project and generated HTML, then runs Node
tests (Python 3, Node 20+). The second exercises the JavaScriptCore wrapper
on supported systems. `sh Tools/verify-ios.sh` performs an unsigned iOS
simulator build on Mac with Xcode 15+ and iOS 17+. It does not install on
a phone or sign the app. This cleaned candidate has separate verification
from the source v0.9 whose native simulator history walkthrough passed
and which was installed as an earlier private beta on a physical iPhone.
No App Store release, real-time synchronization, payment integration or
production security has been established. No real client trial is claimed.

## Project notes

Zhu Zhi Yu directed the product design and workflow requirements, with
AI-assisted development and testing. This clean public demonstration contains the
source, generated demo and synthetic regression fixtures; it excludes the
private project history, signing assets, business data and development logs.
Copyright (c) 2027 Zhu Zhi Yu. All rights reserved. No open-source license is granted. Public source visibility does not grant permission to copy, modify, redistribute or commercially reuse the code outside the rights provided by GitHub’s Terms of Service or applicable law.
