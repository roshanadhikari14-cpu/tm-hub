// UPRIO parent PTM plan, at most 4 A4 pages: where the student stands, the mistakes up close (1 or 2 pages), the month's plan.
// "Since joining" adds its chapter tables. Edit the design here (the old generator in plans/ no longer matches this file).
const baseCss = "\n  :root {\n    --blue: #008cff;\n    --blue-d: #0a63c9;\n    --teal: #00bfba;\n    --green: #12b76a;\n    --green-l: #00e500;\n    --ink: #0f1b2d;\n    --ink-2: #44546a;\n    --ink-3: #7a8799;\n    --line: #e3e9f1;\n    --soft: #f4f8fc;\n    --blue-bg: #eaf4ff;\n    --teal-bg: #e6faf9;\n    --green-bg: #e8f8ef;\n    --amber: #b54708;\n    --amber-bg: #fff4e5;\n    --red: #c4321f;\n    --red-bg: #fdeceb;\n  }\n  @page { size: A4; margin: 0; }\n  * { box-sizing: border-box; }\n  html, body { margin: 0; padding: 0; background: #e9eef4; }\n  body { font-family: 'Inter', system-ui, sans-serif; color: var(--ink); font-size: 10.6pt; line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n  .page { width: 210mm; height: 297mm; margin: 10mm auto; background: #fff; position: relative; overflow: hidden; padding: 13mm 15mm 13mm; display: flex; flex-direction: column; }\n  @media print { html, body { background: #fff; } .page { margin: 0; page-break-after: always; break-after: page; } .page:last-child { page-break-after: auto; break-after: auto; } }\n  .page::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 5px; background: linear-gradient(90deg, var(--blue), var(--teal) 60%, var(--green-l)); }\n  h1, h2, h3, h4 { font-family: 'Plus Jakarta Sans', 'Inter', sans-serif; margin: 0; letter-spacing: -0.2px; }\n  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12mm; }\n  .logo svg { width: 34mm; height: auto; display: block; }\n  .eyebrow { font-family: 'Plus Jakarta Sans', sans-serif; font-size: 8pt; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; color: var(--blue); }\n  h1 { font-size: 24pt; font-weight: 800; line-height: 1.1; margin-top: 2mm; }\n  h1 .hl { color: var(--blue); }\n  .who { margin-top: 2.5mm; color: var(--ink-2); font-size: 10pt; }\n  .who b { color: var(--ink); }\n  .pagehead { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6mm; }\n  .pagehead h2 { font-size: 17pt; font-weight: 800; }\n  .pagehead .logo svg { width: 24mm; }\n  h2.sec { font-size: 12.5pt; font-weight: 800; margin: 4.5mm 0 2.5mm; display: flex; align-items: center; gap: 2.5mm; }\n  h2.sec .n { width: 6.5mm; height: 6.5mm; border-radius: 2mm; background: var(--blue); color: #fff; font-size: 9pt; display: inline-grid; place-items: center; }\n  h2.sec small { font-family: 'Inter', sans-serif; font-weight: 500; font-size: 8.6pt; color: var(--ink-3); margin-left: auto; }\n\n  /* Hero message */\n  .hero { margin-top: 5mm; border-radius: 4mm; background: linear-gradient(120deg, var(--blue-bg), var(--teal-bg)); border: 1px solid #d5e8fb; padding: 4mm 5.5mm; display: grid; grid-template-columns: 1fr auto; gap: 6mm; align-items: center; }\n  .hero p { margin: 0; font-size: 10.4pt; color: var(--ink); line-height: 1.5; }\n  .hero p b { color: var(--blue-d); }\n  .hero .big { text-align: center; padding-left: 6mm; border-left: 1px solid #c9def5; }\n  .hero .big b { display: block; font-family: 'Plus Jakarta Sans'; font-size: 26pt; font-weight: 800; color: var(--green); line-height: 1; }\n  .hero .big span { font-size: 7.8pt; font-weight: 700; color: var(--ink-2); text-transform: uppercase; letter-spacing: 0.6px; }\n\n  /* Stat cards */\n  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }\n  .stat { border: 1px solid var(--line); border-radius: 3mm; padding: 3mm 3.5mm; background: #fff; }\n  .stat b { display: block; font-family: 'Plus Jakarta Sans'; font-size: 16pt; font-weight: 800; line-height: 1.1; }\n  .stat span { display: block; font-size: 8.4pt; color: var(--ink-2); margin-top: 0.6mm; }\n  .stat i { display: inline-block; margin-top: 1.6mm; font-style: normal; font-size: 7.4pt; font-weight: 700; padding: 0.5mm 2mm; border-radius: 10mm; }\n  .ok { background: var(--green-bg); color: #087443; }\n  .warn { background: var(--amber-bg); color: var(--amber); }\n  .mid { background: var(--blue-bg); color: var(--blue-d); }\n\n  /* Subject table */\n  table.subj { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; font-size: 8.9pt; }\n  table.subj th { background: var(--soft); text-align: left; font-size: 7.6pt; text-transform: uppercase; letter-spacing: 0.5px; color: var(--ink-2); padding: 1.8mm 3mm; font-weight: 700; }\n  table.subj td { padding: 1.7mm 3mm; border-top: 1px solid var(--line); vertical-align: middle; }\n  table.subj td.pc { font-family: 'Plus Jakarta Sans'; font-weight: 800; font-size: 11pt; white-space: nowrap; }\n  .bar { height: 2mm; border-radius: 2mm; background: #edf1f6; overflow: hidden; width: 26mm; display: inline-block; vertical-align: middle; margin-right: 2mm; }\n  .bar > span { display: block; height: 100%; border-radius: 2mm; }\n  .tag { display: inline-block; font-size: 7.4pt; font-weight: 700; padding: 0.5mm 2mm; border-radius: 10mm; white-space: nowrap; }\n  .subj-name { font-weight: 600; }\n  .subj-name small { display: block; color: var(--ink-3); font-weight: 500; font-size: 8pt; }\n\n  /* Two columns */\n  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }\n  .box { border-radius: 3mm; padding: 3.5mm 4.5mm; border: 1px solid var(--line); }\n  .box h4 { font-size: 10pt; margin-bottom: 2mm; display: flex; align-items: center; gap: 2mm; }\n  .box ul { margin: 0; padding-left: 4.5mm; }\n  .box li { margin: 1mm 0; }\n  .box.good { background: #f3fbf6; border-color: #cdeedb; }\n  .box.focus { background: #fff9f0; border-color: #f5dfbd; }\n\n  /* Goals */\n  .goals { display: grid; grid-template-columns: repeat(2, 1fr); gap: 3mm; }\n  .goal { display: grid; grid-template-columns: 8mm 1fr; gap: 3mm; align-items: start; border: 1px solid var(--line); border-radius: 3mm; padding: 2.6mm 3.2mm; }\n  .goal .ic { width: 8mm; height: 8mm; border-radius: 2.4mm; display: grid; place-items: center; font-size: 11pt; }\n  .goal b { display: block; font-size: 9.8pt; }\n  .goal span { display: block; font-size: 8.6pt; color: var(--ink-2); margin-top: 0.5mm; }\n  .goal .from { font-size: 8pt; color: var(--ink-3); margin-top: 1mm; }\n  .goal .from em { font-style: normal; font-weight: 700; color: var(--blue-d); }\n\n  /* Subject plans (page 2) */\n  .plan { border-radius: 3.5mm; border: 1px solid var(--line); overflow: hidden; margin-bottom: 4mm; }\n  .plan-head { display: flex; align-items: center; gap: 3mm; padding: 3mm 4.5mm; color: #fff; }\n  .plan-head h3 { font-size: 12.5pt; font-weight: 800; }\n  .plan-head span { margin-left: auto; font-size: 8.4pt; opacity: 0.92; font-weight: 600; }\n  .plan.maths .plan-head { background: linear-gradient(90deg, var(--blue), #2aa3ff); }\n  .plan.science .plan-head { background: linear-gradient(90deg, #00a8a3, var(--teal)); }\n  .plan.basics .plan-head { background: linear-gradient(90deg, #0f9f58, #22c26b); }\n  .plan-body { display: grid; grid-template-columns: 1.1fr 1fr; gap: 0; }\n  .plan-body > div { padding: 3.5mm 4.5mm; }\n  .plan-body > div + div { border-left: 1px solid var(--line); background: var(--soft); }\n  .plan-body h4 { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.6px; color: var(--ink-3); margin-bottom: 2mm; font-weight: 800; }\n  .step { display: grid; grid-template-columns: 5.5mm 1fr; gap: 2.5mm; margin-bottom: 2.4mm; }\n  .step .k { width: 5.5mm; height: 5.5mm; border-radius: 50%; display: grid; place-items: center; font-size: 7.6pt; font-weight: 800; color: #fff; margin-top: 0.4mm; }\n  .maths .k { background: var(--blue); }\n  .science .k { background: var(--teal); }\n  .basics .k { background: var(--green); }\n  .step b { display: block; font-size: 9.6pt; }\n  .step span { display: block; font-size: 8.6pt; color: var(--ink-2); }\n  .why li { font-size: 8.8pt; margin: 1.2mm 0; color: var(--ink-2); }\n  .why li b { color: var(--ink); }\n  .why { margin: 0; padding-left: 4mm; }\n  .target { margin-top: 2.5mm; font-size: 8.6pt; background: #fff; border: 1px dashed #b8d8f8; border-radius: 2.4mm; padding: 2mm 3mm; color: var(--ink-2); }\n  .target b { color: var(--blue-d); }\n  .science .target { border-color: #a9e6e3; }\n  .science .target b { color: #00837f; }\n  .basics .target { border-color: #b9e7cd; }\n  .basics .target b { color: #087443; }\n\n  /* Calendar (page 3) */\n  .weeks { display: grid; gap: 2.2mm; }\n  .week { display: grid; grid-template-columns: 27mm 1fr 1fr 1fr; border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; }\n  .week > div { padding: 2.1mm 3mm; font-size: 8.6pt; }\n  .week .wk { background: var(--soft); }\n  .week .wk b { display: block; font-family: 'Plus Jakarta Sans'; font-size: 10.2pt; font-weight: 800; }\n  .week .wk span { font-size: 8pt; color: var(--ink-3); }\n  .week .c { border-left: 1px solid var(--line); }\n  .week .c small { display: block; font-size: 7.2pt; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase; margin-bottom: 0.6mm; }\n  .c.m small { color: var(--blue); }\n  .c.s small { color: #00a8a3; }\n  .c.b small { color: var(--green); }\n  .weekhead { display: grid; grid-template-columns: 27mm 1fr 1fr 1fr; font-size: 7.6pt; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase; color: var(--ink-3); padding: 0 3mm 0.8mm; }\n  .weekhead span:nth-child(2) { color: var(--blue); } .weekhead span:nth-child(3) { color: #00a8a3; } .weekhead span:nth-child(4) { color: var(--green); }\n  .milestone { display: inline-block; margin-top: 1mm; font-size: 7.4pt; font-weight: 700; padding: 0.4mm 2mm; border-radius: 10mm; background: var(--blue-bg); color: var(--blue-d); }\n\n  .help { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }\n  .help .box { padding: 2.6mm 3.2mm; }\n  .help .box b { display: block; font-size: 9.4pt; margin-bottom: 0.8mm; }\n  .help .box span { font-size: 8.5pt; color: var(--ink-2); }\n  .help .ic { font-size: 11pt; display: block; margin-bottom: 0.6mm; }\n\n  .checkins { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }\n  .chk { border-radius: 3mm; background: linear-gradient(135deg, var(--blue-bg), var(--teal-bg)); padding: 3mm 3.5mm; }\n  .chk small { font-size: 7.4pt; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase; color: var(--blue-d); }\n  .chk b { display: block; font-size: 9.6pt; margin-top: 0.6mm; }\n  .chk span { font-size: 8.4pt; color: var(--ink-2); }\n\n  .cycle { display: grid; grid-template-columns: repeat(5, 1fr); gap: 2.5mm; }\n  .cy { position: relative; border-radius: 3mm; padding: 2.4mm 2.6mm; background: linear-gradient(160deg, var(--blue-bg), var(--teal-bg)); border: 1px solid #d5e8fb; }\n  .cy .ci { display: block; font-size: 13pt; margin-bottom: 1mm; }\n  .cy b { display: block; font-family: 'Plus Jakarta Sans'; font-size: 10pt; font-weight: 800; color: var(--blue-d); }\n  .cy span:last-child { display: block; font-size: 8.2pt; color: var(--ink-2); margin-top: 0.5mm; line-height: 1.35; }\n  .cy + .cy::before { content: '›'; position: absolute; left: -2.4mm; top: 50%; transform: translateY(-50%); font-weight: 800; color: var(--teal); font-size: 12pt; }\n  .foot { margin-top: auto; padding-top: 3mm; border-top: 1px solid var(--line); display: flex; justify-content: space-between; font-size: 7.8pt; color: var(--ink-3); }\n  .note { font-size: 8pt; color: var(--ink-3); margin-top: 2.5mm; }\n";
const logo = "<svg viewBox=\"0 0 77 19\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\">\n<g>\n<g>\n<path d=\"M67.4222 0.5C61.3527 0.5 58.1084 4.33693 58.1084 9.5C58.1084 15.0816 61.8411 18.5 67.4222 18.5C73.0032 18.5 76.7359 15.0816 76.7359 9.5C76.7359 3.91837 73.2128 0.5 67.4222 0.5ZM67.4222 15.081C64.0731 15.081 62.12 13.0232 62.12 9.49941C62.12 5.97566 64.0737 3.91777 67.4222 3.91777C70.7707 3.91777 72.6894 5.94073 72.6894 9.49941C72.6894 13.0581 70.7707 15.081 67.4222 15.081Z\" fill=\"#010101\"/>\n<path d=\"M56.1178 0.778748H52.0713V18.2205H56.1178V0.778748Z\" fill=\"#010101\"/>\n<path d=\"M46.3506 12.8833L46.2925 12.7839C48.6654 11.6377 49.6647 9.1956 49.6647 7.09272C49.6647 3.18593 46.9438 0.778748 43.037 0.778748H35.3975V18.2205H39.444V13.4416H42.41L43.246 14.872C44.7462 17.4532 46.1066 18.465 49.5599 18.465H49.6647V15.2207C47.9206 15.0809 47.1883 14.3137 46.3506 12.8833Z\" fill=\"#010101\"/>\n<path d=\"M27.4602 0.778687H19.0801V18.2204H23.1266V13.4416H27.4602C30.8786 13.4416 33.8358 11.4879 33.8358 7.09266C33.8008 3.39486 31.1574 0.778687 27.4602 0.778687Z\" fill=\"#010101\"/>\n<path d=\"M8.23273 18.4993C13.4651 18.4993 16.4305 15.4995 16.4305 10.5111V0.778748H12.384V10.5111C12.384 13.3718 11.0585 15.0809 8.23273 15.0809C5.58163 15.0809 4.04651 13.4416 4.04651 10.5111V0.778748H0V10.5111C0 15.4995 3.06966 18.4993 8.23273 18.4993Z\" fill=\"#010101\"/>\n</g>\n<path d=\"M43.3673 9.98729H38.5879L40.9223 7.09227L38.5879 4.2316H43.3673L45.6662 7.09227L43.3673 9.98729Z\" fill=\"#00E500\"/>\n<path d=\"M31.1299 9.98729H35.3996L37.3852 7.09227L35.3996 4.2316H31.1299V9.98729Z\" fill=\"#00BFBA\"/>\n<path d=\"M28.5097 4.23157H23.1992V9.98726H28.5097V4.23157Z\" fill=\"#008CFF\"/>\n</g>\n</svg>";
const extraCss = `
  .p3 { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; font-size: 9.6pt; }
  .p3 th { background: var(--soft); text-align: left; font-size: 7.8pt; text-transform: uppercase; letter-spacing: 0.5px; color: var(--ink-2); padding: 2mm 3.5mm; font-weight: 700; }
  .p3 td { padding: 2.4mm 4mm; border-top: 1px solid var(--line); vertical-align: top; }
  .p3 ul { margin: 0; padding-left: 4.2mm; }
  .p3 li { margin: 0.6mm 0; line-height: 1.4; color: var(--ink); }
  .p3-area { white-space: nowrap; }
  .p3-area .ic { display: inline-grid; place-items: center; width: 7mm; height: 7mm; border-radius: 2mm; margin-right: 2mm; vertical-align: middle; font-size: 10.5pt; }
  .p3-area b { font-size: 11pt; vertical-align: middle; }
  .p3-aim { background: #f6fbf8; color: #0c5d36; font-size: 10pt; line-height: 1.45; }
  .p3-aim em { font-style: normal; font-weight: 700; color: #087443; }
  .p3-flow { margin: 3.4mm 0 1mm; font-size: 9.6pt; color: var(--ink-2); background: var(--blue-bg); border-radius: 2.4mm; padding: 2mm 3.5mm; }
  .p3-flow b { color: var(--blue-d); }
  .p3-two { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; }
  .p3-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 2mm; font-size: 8.8pt; line-height: 1.38; color: var(--ink-2); }
  .p3-list li { border: 1px solid var(--line); border-radius: 2.6mm; padding: 2.1mm 3mm 2.1mm 8mm; position: relative; }
  .p3-list li b { color: var(--ink); }
  .p3-list.check li::before { content: '✓'; position: absolute; left: 3mm; top: 1.6mm; color: var(--green); font-weight: 800; }
  .p3-list.when li { padding-left: 3mm; }
  .p3-list.when li span { display: block; font-size: 7.4pt; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: var(--blue-d); }
  .page { padding: 12mm 14mm 12mm; }
  .hero { margin-top: 4mm; padding: 3.2mm 5mm; }
  .hero p { font-size: 9.7pt; line-height: 1.45; }
  .hero .big b { font-size: 22pt; }
  h2.sec { margin: 3.6mm 0 2mm; font-size: 12pt; }
  .stat { padding: 2.3mm 3mm; }
  .stat b { font-size: 14.5pt; }
  .stat span { font-size: 8pt; }
  table.subj td { padding: 1.35mm 3mm; }
  table.subj td.pc { font-size: 10pt; }
  .two .box { padding: 2.6mm 4mm; }
  .two .box h4 { margin-bottom: 1.2mm; }
  .two .box li { margin: 0.5mm 0; font-size: 9pt; }
  .talk { margin-top: 3mm; display: grid; grid-template-columns: 1fr 1fr; gap: 1.2mm 5mm; border: 1px solid #d5e8fb; border-radius: 3mm; padding: 2.4mm 4mm; background: #fbfdff; }
  .talk h4 { grid-column: 1 / -1; font-size: 9.6pt; color: var(--blue-d); margin: 0 0 0.5mm; }
  .talk div { font-size: 8.6pt; display: flex; gap: 2mm; align-items: flex-start; color: var(--ink); }
  .talk div b.n { flex: 0 0 4.6mm; height: 4.6mm; border-radius: 50%; background: var(--blue); color: #fff; font-size: 7pt; display: grid; place-items: center; margin-top: 0.3mm; }
  .intro { font-size: 9.6pt; color: var(--ink-2); background: var(--amber-bg); border: 1px solid #f5dfbd; border-radius: 3mm; padding: 2.6mm 4mm; margin-bottom: 3.5mm; }
  .intro b { color: var(--ink); }
  .mist { display: grid; gap: 3mm; }
  .mist.n4 { grid-template-columns: 1fr 1fr; }
  .mist.n6 { grid-template-columns: 1fr 1fr 1fr; gap: 2.6mm; }
  .mist.n6 .mc { grid-template-rows: 34mm auto; }
  .mist.n6 .mc .ph img { max-height: 34mm; }
  .mist.n6 .mc .tx { padding: 2mm 2.6mm; font-size: 7.8pt; gap: 1mm; }
  .mist.n6 .mc .tx h5 { font-size: 8.4pt; flex-direction: column; align-items: flex-start; gap: 0.8mm; }
  .mist.n6 .mc .tx .ok-ans { padding: 1mm 2mm; }
  .catab { width: 100%; border-collapse: separate; border-spacing: 0; margin-top: 4mm; font-size: 8.3pt; border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; }
  .catab th { background: var(--soft); text-align: left; font-size: 7.2pt; text-transform: uppercase; letter-spacing: 0.4px; color: var(--ink-2); padding: 1.6mm 2.4mm; }
  .catab td { padding: 1.5mm 2.4mm; border-top: 1px solid var(--line); vertical-align: top; }
  .catab tr.cah td { background: var(--blue-bg); font-family: 'Plus Jakarta Sans'; font-weight: 800; font-size: 9.4pt; color: var(--blue-d); padding: 1.6mm 2.4mm; }
  .catab tr.cah small { font-family: 'Inter'; font-weight: 500; color: var(--ink-3); margin-left: 2mm; }
  .catab .can b { display: block; font-size: 8.6pt; } .catab .can small, .catab .caj small { display: block; color: var(--ink-3); font-size: 7pt; }
  .catab .cap { white-space: nowrap; font-weight: 800; } .catab .cap .bar { margin-right: 1.6mm; }
  .catab .caj { white-space: nowrap; } .catab .caq { color: var(--ink-2); font-size: 7.6pt; }
  .catab .cai { font-size: 7.6pt; color: var(--ink-2); } .catab .cag { color: var(--amber); } .catab .cam { color: var(--red); }
  .chsum { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
  .chsum > div { border: 1px solid var(--line); border-radius: 3mm; padding: 2.4mm 3mm; background: var(--soft); }
  .chsum b { display: block; font-family: 'Plus Jakarta Sans'; font-size: 11pt; font-weight: 800; line-height: 1.2; }
  .chsum span { font-size: 7.8pt; color: var(--ink-3); }
  .chips2 { display: flex; flex-wrap: wrap; gap: 1.6mm; margin: 1.6mm 0; }
  .chips2 .chip { font-size: 7.6pt; font-weight: 700; padding: 0.6mm 2.2mm; border-radius: 10mm; background: var(--blue-bg); color: var(--blue-d); }
  .chrows { display: grid; gap: 1.6mm; margin-top: 3mm; }
  .chr { display: grid; grid-template-columns: 52mm 14mm 14mm 1fr; align-items: center; gap: 2mm; border: 1px solid var(--line); border-left: 1.2mm solid var(--blue); border-radius: 2.4mm; padding: 1.5mm 3mm; font-size: 8pt; }
  .chr.sci { border-left-color: var(--teal); }
  .chr b { font-size: 8.6pt; } .chr small { color: var(--ink-3); font-size: 7pt; text-transform: uppercase; font-weight: 800; } .chr .chp2 { font-family: 'Plus Jakarta Sans'; font-weight: 800; font-size: 10pt; } .chr em { font-style: normal; color: var(--ink-2); }
  .chg2 { column-count: 2; column-gap: 3mm; margin-top: 3.5mm; }
  .chg2 .chc { break-inside: avoid; margin-bottom: 3mm; }
  .chc { border: 1px solid var(--line); border-left: 1.2mm solid var(--blue); border-radius: 3mm; padding: 2.8mm 3.4mm; background: #fff; }
  .chc.sci { border-left-color: var(--teal); }
  .chh { display: flex; justify-content: space-between; gap: 2mm; }
  .chh small { font-size: 7pt; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: var(--ink-3); }
  .chh h5 { margin: 0.4mm 0 0; font-size: 10pt; font-family: 'Plus Jakarta Sans'; line-height: 1.2; }
  .chh em { font-style: normal; font-size: 7.6pt; color: var(--ink-3); }
  .chp { text-align: right; font-family: 'Plus Jakarta Sans'; font-size: 16pt; font-weight: 800; line-height: 1; white-space: nowrap; }
  .chp span { display: block; font-family: 'Inter'; font-size: 6.8pt; font-weight: 600; color: var(--ink-3); margin-top: 0.6mm; }
  .chs { margin: 1.6mm 0 0; font-size: 8.2pt; color: var(--ink-2); font-weight: 600; }
  .spark { display: flex; gap: 1.6mm; align-items: flex-end; height: 12mm; margin: 5mm 0 5.5mm; }
  .spark span { flex: 1; height: 100%; position: relative; display: flex; align-items: flex-end; }
  .spark i { display: block; width: 100%; border-radius: 0.8mm 0.8mm 0 0; }
  .spark b { position: absolute; top: -3mm; left: 0; right: 0; text-align: center; font-size: 6.6pt; color: var(--ink-2); }
  .spark em { position: absolute; bottom: -3.6mm; left: -1mm; right: -1mm; text-align: center; font-style: normal; font-size: 6pt; color: var(--ink-3); white-space: nowrap; }
  .chl { margin: 1.4mm 0 0; font-size: 8pt; color: var(--ink); line-height: 1.4; }
  .chg { margin: 1.2mm 0 0; font-size: 7.8pt; line-height: 1.35; padding: 1mm 2mm; border-radius: 1.6mm; }
  .chg.more { background: none; color: var(--ink-2); font-size: 6.8pt; padding: 0 2mm; margin-top: 0.4mm; }
  .chg.ok { background: var(--green-bg); color: #087443; } .chg.warn { background: var(--amber-bg); color: var(--amber); } .chg.miss { background: var(--red-bg); color: var(--red); }
  .chg2.n6 { column-gap: 2.4mm; margin-top: 2.4mm; } .chg2.n6 .chc { margin-bottom: 2.4mm; } .chg2.n6 .chg { margin-top: 0.8mm; padding: 0.6mm 1.8mm; } .chg2.n6 .chl { margin-top: 1mm; } .chg2.n6 .chs { margin-top: 0.8mm; }
  .chc:has(+ .chc) { }
  .chg2.n6 .chc { padding: 2.2mm 3mm; } .chg2.n6 .spark { height: 9mm; margin: 4.4mm 0 5mm; } .chg2.n6 .chh h5 { font-size: 9.2pt; } .chg2.n6 .chp { font-size: 14pt; } .chg2.n6 .chl, .chg2.n6 .chg { font-size: 7.4pt; }
  .ins { display: grid; grid-template-columns: 1fr 1fr; gap: 3.2mm; margin-top: 3mm; }
  .icard { border: 1px solid var(--line); border-radius: 3mm; padding: 3mm 3.8mm; background: #fff; border-left: 1.2mm solid var(--blue); }
  .icard.sci { border-left-color: var(--teal); } .icard.hab { border-left-color: #f0a23b; } .icard.bas { border-left-color: var(--green); } .icard.pri { border-left-color: #c4321f; } .icard.oth { border-left-color: var(--ink-3); }
  .icard h4 { font-size: 9.8pt; margin-bottom: 1.6mm; }
  .icard ul { margin: 0; padding-left: 4mm; font-size: 8.9pt; color: var(--ink-2); line-height: 1.45; }
  .icard li { margin: 1mm 0; } .icard b { color: var(--ink); }
  .ins.roomy { gap: 3.4mm; margin-top: 4mm; } .ins.roomy .icard { padding: 3.6mm 4.2mm; } .ins.roomy .icard h4 { font-size: 10.6pt; margin-bottom: 2.4mm; } .ins.roomy .icard ul { font-size: 9.6pt; } .ins.roomy .icard li { margin: 1.6mm 0; }
  .ins.tight .icard { padding: 2.2mm 3mm; } .ins.tight .icard ul { font-size: 8.2pt; }
  .subjs { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; margin-bottom: 3mm; }
  .sbox { border-radius: 3mm; padding: 2.4mm 3.6mm; border: 1px solid var(--line); background: #fff; }
  .sbox h4 { margin: 0 0 0.8mm; font-size: 9.4pt; }
  .sbox p { margin: 0; font-size: 8.4pt; line-height: 1.4; color: var(--ink-2); }
  .sbox.maths { background: #f3f9ff; border-color: #d5e8fb; } .sbox.sci { background: #f2fbf6; border-color: #cdeedb; }
  .mist.n3 { grid-template-columns: 1fr; }
  .mc { border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; display: grid; background: #fff; }
  .mist.n4 .mc { grid-template-rows: 35mm auto; }
  .mist.n3 .mc { grid-template-columns: 78mm 1fr; min-height: 44mm; }
  .mc .ph { background: #f1f3f7; display: grid; place-items: center; overflow: hidden; }
  .mc .ph img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
  .mist.n3 .mc .ph img { max-height: 52mm; }
  .mist.n4 .mc .ph img { max-height: 35mm; }
  .mc .tx { padding: 2.6mm 3.4mm; font-size: 8.7pt; color: var(--ink-2); display: grid; gap: 1.4mm; align-content: start; }
  .mc .tx h5 { margin: 0; font-family: 'Plus Jakarta Sans'; font-size: 9.4pt; color: var(--ink); display: flex; justify-content: space-between; gap: 2mm; align-items: center; }
  .mc .tx .lbl { font-size: 7pt; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: var(--ink-3); display: block; }
  .mc .tx .ok-ans { background: var(--green-bg); color: #0c5d36; border-radius: 2mm; padding: 1.4mm 2.4mm; }
  .mc .tx .ok-ans b { color: #087443; }
  .dt2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
  .dt-col h3 { font-size: 11pt; font-weight: 800; margin: 0 0 1.6mm; display: flex; align-items: baseline; gap: 2mm; }
  .dt-col h3 small { font-family: 'Inter'; font-weight: 500; font-size: 7.6pt; color: var(--ink-3); margin-left: auto; }
  table.dt { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; font-size: 8.4pt; table-layout: fixed; }
  table.dt td { padding: 1.3mm 2mm; border-top: 1px solid var(--line); vertical-align: middle; }
  table.dt.dense td { padding: 0.5mm 1.6mm; font-size: 7.8pt; line-height: 1.2; } table.dt.dense .bar { height: 1.6mm; }
  table.dt tr:first-child td { border-top: 0; }
  .dn { font-weight: 600; line-height: 1.25; width: 44%; }
  .ds { white-space: nowrap; width: 26%; } .ds b { font-family: 'Plus Jakarta Sans'; font-weight: 800; margin-left: 1mm; }
  .dash { color: var(--ink-3); }
  .dg { text-align: right; width: 30%; }
  table.dt .tag { font-size: 6.8pt; padding: 0.4mm 1.6mm; }
  .tag.grey { background: #eef0f6; color: #5b6478; }
  .eng { display: grid; gap: 1.6mm; }
  .er { display: grid; grid-template-columns: 28mm 1fr 16mm 52mm; gap: 3mm; align-items: center; font-size: 8.6pt; }
  .el { font-weight: 700; } .eb { height: 2.6mm; background: #e8ecf3; border-radius: 1.3mm; overflow: hidden; } .eb i { display: block; height: 100%; border-radius: 1.3mm; }
  .ev { font-family: 'Plus Jakarta Sans'; font-weight: 800; text-align: right; } .en { color: var(--ink-3); font-size: 7.8pt; }
  .prio { display: grid; gap: 1.4mm; font-size: 8.6pt; } .prio div { display: grid; grid-template-columns: 30mm 1fr; gap: 3mm; } .prio b { color: var(--ink); } .prio span { color: var(--ink-2); }
  .also { margin-top: 3mm; display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; }
  .also .box { padding: 3mm 3.6mm; }
  .also .box h4 { font-size: 9.6pt; margin-bottom: 1.6mm; }
  .also ul { margin: 0; padding-left: 4.4mm; font-size: 8.7pt; color: var(--ink-2); }
  .also li { margin: 0.8mm 0; }
  .also p { margin: 0; font-size: 8.7pt; color: var(--ink-2); line-height: 1.45; }
  .chips { display: flex; flex-wrap: wrap; gap: 1.6mm; margin-top: 2mm; }
  .chips span { font-size: 8pt; font-weight: 700; padding: 0.8mm 2.6mm; border-radius: 10mm; background: var(--green-bg); color: #087443; }
  .exam { margin: 0 0 3.5mm; border-radius: 3mm; padding: 2.8mm 4mm; background: linear-gradient(90deg, #fff1e0, #fff8ef); border: 1px solid #f5d2a6; font-size: 9.4pt; color: #8a4300; font-weight: 600; }
  .cycle { display: grid; grid-template-columns: repeat(5, 1fr); gap: 2.5mm; }
  .cy { position: relative; border-radius: 3mm; padding: 2.4mm 2.6mm; background: linear-gradient(160deg, var(--blue-bg), var(--teal-bg)); border: 1px solid #d5e8fb; }
  .cy .ci { display: block; font-size: 12pt; margin-bottom: 0.8mm; }
  .cy b { display: block; font-family: 'Plus Jakarta Sans'; font-size: 9.8pt; font-weight: 800; color: var(--blue-d); }
  .cy span:last-child { display: block; font-size: 8pt; color: var(--ink-2); margin-top: 0.5mm; line-height: 1.35; }
  .cy + .cy::before { content: '›'; position: absolute; left: -2.4mm; top: 50%; transform: translateY(-50%); font-weight: 800; color: var(--teal); font-size: 12pt; }
  .help .box { padding: 2.6mm 3.2mm; }
  .help .ic { font-size: 11pt; display: block; margin-bottom: 0.6mm; }
  .fit { display: grid; gap: 3.2mm; align-content: start; }
  .pat { border: 1px solid var(--line); border-radius: 3mm; padding: 3mm 4mm; background: var(--soft); }
  .pat p { margin: 0 0 2mm; font-size: 9.8pt; line-height: 1.4; color: var(--ink); }
  .pat .pbar { display: flex; gap: 0.6mm; height: 3.4mm; border-radius: 1.7mm; overflow: hidden; }
  .pat .pbar i { display: block; height: 100%; }
  .pat .pkey { display: flex; flex-wrap: wrap; gap: 1mm 5mm; margin-top: 2mm; font-size: 8.2pt; color: var(--ink-2); }
  .pat .pkey span { display: inline-flex; align-items: baseline; gap: 1.4mm; }
  .pat .pkey i { width: 2.6mm; height: 2.6mm; border-radius: 0.8mm; display: inline-block; }
  .pat .pkey b { color: var(--ink); }
  .nb { border: 1px solid var(--line); border-radius: 3mm; background: #fff; overflow: hidden; }
  .nb-h { display: flex; align-items: center; gap: 2.4mm; padding: 2mm 3.6mm; background: var(--soft); border-bottom: 1px solid var(--line); }
  .nb-h h5 { margin: 0; font-family: 'Plus Jakarta Sans'; font-size: 10.4pt; font-weight: 800; line-height: 1.25; }
  .nb-h small { color: var(--ink-3); font-size: 7.6pt; flex: 1; }
  .nb-h .tag { flex: none; }
  .nb-b { display: grid; grid-template-columns: 74mm 1fr; gap: 3.6mm; padding: 2.8mm 3.6mm 3mm; font-size: 8.9pt; line-height: 1.42; color: var(--ink-2); align-items: start; }
  .nb.wide .nb-b { grid-template-columns: 1fr; gap: 2.4mm; }
  .nb-p { border-radius: 2mm; overflow: hidden; background: #f1f3f7; text-align: center; border: 1px solid var(--line); }
  .nb-p img { display: block; margin: 0 auto; max-width: 100%; max-height: 54mm; object-fit: contain; }
  .nb.wide .nb-p img { width: 100%; max-height: 38mm; }
  .nb-q { margin: 0 0 1.6mm; } .nb-q b { color: var(--ink); }
  .nb-t > div { margin-bottom: 1.6mm; } .nb-t > div:last-child { margin-bottom: 0; }
  .nb.wide .nb-t { display: grid; grid-template-columns: 1fr 1fr; gap: 1.6mm 3.6mm; } .nb.wide .nb-t > div { margin: 0; } .nb.wide .nb-tip { grid-column: 1 / -1; }
  .nb-lb { display: block; font-size: 7.4pt; font-weight: 700; margin-bottom: 0.3mm; }
  .nb-bad { background: var(--red-bg); border-radius: 2mm; padding: 1.5mm 2.6mm; } .nb-bad .nb-lb { color: var(--red); } .nb-bad q { quotes: '“' '”'; color: var(--ink); font-weight: 600; }
  .nb-ok { background: var(--green-bg); border-radius: 2mm; padding: 1.5mm 2.6mm; color: #0c5d36; } .nb-ok .nb-lb { color: #087443; }
  .nb-ok ol { margin: 0; padding-left: 4.4mm; } .nb-ok li { margin: 0.3mm 0; font-weight: 600; }
  .nb-tip { color: var(--amber); font-weight: 600; font-size: 8.6pt; }
  .nb-two { display: grid; grid-template-columns: 1fr 1fr; gap: 3.2mm; align-items: start; }
  .nb-box { border: 1px solid var(--line); border-radius: 3mm; padding: 2.8mm 3.6mm; font-size: 8.7pt; color: var(--ink-2); line-height: 1.42; }
  .nb-box h4 { margin: 0 0 1.4mm; font-size: 10pt; color: var(--ink); } .nb-box p { margin: 0 0 1.2mm; } .nb-box b { color: var(--ink); }
  .nb-box ul { margin: 0 0 1.4mm; padding-left: 4mm; } .nb-box li { margin: 0.4mm 0; }
  .nb-box .row { display: grid; grid-template-columns: 1fr auto; gap: 2mm; margin-bottom: 1mm; } .nb-box .row b:last-child { font-family: 'Plus Jakarta Sans'; white-space: nowrap; }
  .nb-pr { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm 5mm; margin: 0; padding: 0; list-style: none; counter-reset: q; }
  .nb-pr li { counter-increment: q; padding-left: 5.4mm; position: relative; margin: 0; } .nb-pr li::before { content: counter(q); position: absolute; left: 0; top: 0.2mm; font-weight: 800; color: var(--blue-d); }
  .nb-pr small { display: block; color: var(--ink-3); font-size: 7.8pt; }
  .fit.small .lx { display: none; } .fit.small .nb-p img { max-height: 40mm; } .fit.small .nb.wide .nb-p img { max-height: 27mm; width: auto; }
  .mo-top { display: grid; grid-template-columns: 50mm 1fr; gap: 5mm; align-items: center; background: linear-gradient(120deg, var(--blue-bg), var(--teal-bg)); border: 1px solid #d5e8fb; border-radius: 3mm; padding: 3.4mm 5mm; }
  .mo-big b { display: block; font-family: 'Plus Jakarta Sans'; font-size: 25pt; font-weight: 800; line-height: 1.1; color: var(--blue-d); } .mo-big span { font-size: 8.4pt; color: var(--ink-2); line-height: 1.4; display: block; }
  .mo-top ul { margin: 0; padding-left: 4mm; font-size: 9.4pt; line-height: 1.45; color: var(--ink); } .mo-top li { margin: 0.7mm 0; }
  .mo-card { border: 1px solid var(--line); border-radius: 3mm; padding: 3mm 4mm; } .mo-card h4 { margin: 0 0 2.4mm; font-size: 10pt; } .mo-card h4 small { font-weight: 500; font-size: 7.8pt; color: var(--ink-3); }
  .mo-chart { display: flex; gap: 3mm; } .mo-col { flex: 1; text-align: center; min-width: 0; }
  .mo-bar { height: 34mm; padding-top: 5mm; display: flex; align-items: flex-end; justify-content: center; border-bottom: 1px solid var(--line); }
  .mo-bar i { display: block; width: 62%; max-width: 15mm; border-radius: 1.4mm 1.4mm 0 0; position: relative; } .mo-bar b { position: absolute; left: -4mm; right: -4mm; top: -5mm; font-style: normal; font-size: 9.4pt; font-family: 'Plus Jakarta Sans'; font-weight: 800; color: var(--ink); }
  .mo-col strong { display: block; font-size: 8.4pt; margin-top: 1.2mm; } .mo-col small { font-size: 7.6pt; color: var(--ink-3); }
  .mo-t { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; font-size: 8.8pt; }
  .mo-t th { background: var(--soft); text-align: center; font-size: 7.6pt; color: var(--ink-2); padding: 1.8mm 2mm; font-weight: 700; } .mo-t td { padding: 1.4mm 2mm; border-top: 1px solid var(--line); text-align: center; font-weight: 600; font-variant-numeric: tabular-nums; }
  .mo-t th:first-child, .mo-t td:first-child { text-align: left; padding-left: 3.4mm; } .mo-t small { display: block; font-weight: 500; font-size: 7.2pt; color: var(--ink-3); } .mo-t td.g { color: #087443; } .mo-t td.w { color: var(--amber); background: #fffaf2; }
  .mo-cov { display: grid; gap: 1.8mm; } .mo-cov > div { display: grid; grid-template-columns: 22mm 1fr; gap: 2mm; align-items: start; padding-top: 1.8mm; border-top: 1px solid var(--line); } .mo-cov > div:first-child { border-top: 0; padding-top: 0; } .mo-cov strong { font-size: 8.8pt; }
  .mo-sub { display: flex; flex-wrap: wrap; gap: 1mm 1.4mm; align-items: center; margin-bottom: 0.8mm; } .mo-sub small { width: 12mm; font-size: 7.4pt; color: var(--ink-3); font-weight: 600; } .mo-chip { font-size: 7.9pt; background: var(--soft); border: 1px solid var(--line); border-radius: 1.4mm; padding: 0.4mm 1.8mm; }
  .rdy { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
  .rdy .more { font-size: 7.8pt; color: var(--ink-3); margin: 1mm 0 0; }
`;

const bar = (v, cls) => {
  if (v == null) return '<span style="color:var(--ink-3)">—</span>';
  const color = cls === 'ok' ? 'var(--green)' : cls === 'warn' ? '#f0a23b' : 'var(--blue)';
  return `<span class="bar"><span style="width:${Math.max(4, Math.min(100, v))}%;background:${color}"></span></span>${v}%`;
};
const hasCh = (s) => !!(s.chapters && s.chapters.list && s.chapters.list.length && s.chapters.total > 0);
const foot = (s) => `<div class="foot"><span>UPRIO · Personal Learning Plan · ${s.month}</span><span>${s.name} · Grade ${s.grade} · Page {{PG}} of {{TOT}}</span></div>`;
const head = (eyebrow, h) => `<div class="pagehead"><div><div class="eyebrow">${eyebrow}</div><h2>${h}</h2></div><div class="logo">${logo}</div></div>`;

function page1(s) {
  return `<section class="page">
  <div class="top">
    <div>
      <div class="eyebrow">Personal Learning Plan · ${s.month}</div>
      <h1>${s.first}’s <span class="hl">${s.monthName}</span> Plan</h1>
      <div class="who"><b>${s.name}</b> · Grade ${s.grade} · ${s.school}<br>Tutor Manager: <b>${s.tm}</b></div>
    </div>
    <div class="logo">${logo}</div>
  </div>
  <div class="fit" style="display:block">
  <div class="hero"><p>${s.hero}</p><div class="big"><b>${s.big[0]}</b><span>${s.big[1]}</span></div></div>
  <div class="talk"><h4>💬 What we will discuss today</h4>${s.talk.map((t, i) => `<div><b class="n">${i + 1}</b><span>${String(t).replace(/ \(page \d+\)/g, '')}</span></div>`).join('')}</div>
  <h2 class="sec"><span class="n">1</span>Where ${s.first} stands today <small>UPRIO reports${s.period ? ', ' + s.period : ''}</small></h2>
  <div class="stats">${s.stats.map(([v, l, c, t]) => `<div class="stat"><b>${v}</b><span>${l}</span><i class="${c}">${t}</i></div>`).join('')}</div>
  <h2 class="sec"><span class="n">2</span>${s.examLine ? 'Upcoming exam chapters' : 'Subject snapshot'} ${s.examLine ? `<small>${s.examLine}</small>` : ''}</h2>
  <table class="subj"><thead><tr><th>Subject · Chapter</th><th>Score</th><th>What it means</th></tr></thead><tbody>
    ${s.snapshot.map(([n, sub, v, c, tag, m]) => `<tr><td class="subj-name">${n}<small>${sub}</small></td><td class="pc">${bar(v, c)}</td><td><span class="tag ${c}">${tag}</span> ${m}</td></tr>`).join('')}
  </tbody></table>
  <div class="two" style="margin-top:3.5mm">
    <div class="box good"><h4>⭐ ${s.first}’s strengths</h4><ul>${s.strengths.map((x) => `<li>${x}</li>`).join('')}</ul></div>
    <div class="box focus"><h4>🎯 What we will work on</h4><ul>${s.workOn.map((x) => `<li>${x}</li>`).join('')}</ul></div>
  </div>
  </div>
  ${foot(s, 1)}
</section>`;
}

// When few or no notebook photos are available, fill the page with analysis of the student's reports
function insights(s) {
  const d = s.detail || {};
  const k = s.mistakes.length;
  if (k >= 4) return '';
  const rows = d.rows || {};
  const weak = (sub) => (rows[sub] || []).filter((c) => c.pct != null && c.pct < 85).sort((a, b) => a.pct - b.pct).slice(0, 3);
  const open = (sub) => (rows[sub] || []).filter((c) => c.pct == null).slice(0, 3);
  const li = (a) => a.map((x) => '<li>' + x + '</li>').join('');
  const chap = (sub) => {
    const w = weak(sub).map((c) => '<b>' + c.name + '</b> is at ' + c.pct + '% (' + c.tag.toLowerCase() + ')');
    const o = open(sub);
    if (o.length) w.push('No result yet for <b>' + o.map((c) => c.name).join(', ') + '</b>; a quick check test will show where it stands');
    return w;
  };
  const cards = [];
  const mm = chap('Maths');
  cards.push(['📐', 'Maths: what the reports show', mm.length ? mm : ['Chapter results look healthy. We will keep them above 90% with short revision tests.'], 'maths']);
  const ss = chap('Science');
  if (s.writing) ss.push(s.writing);
  cards.push(['🔬', 'Science: what the reports show', ss.length ? ss : ['Chapter results look healthy. We will keep practising full-marks answers.'], 'sci']);
  const eng = (d.eng || []).filter((e) => e.pct != null && e.pct < 85).map((e) => '<b>' + e.label + ' ' + e.value + '</b>: ' + e.note);
  (d.missed || []).forEach((x) => eng.push('Missed session: ' + x));
  cards.push(['⏱️', 'Habits and routine', eng.length ? eng : ['Attendance, punctuality and practice are on track. The aim is to keep this rhythm.'], 'hab']);
  if (d.basics && d.basics.length) cards.push(['🧱', 'Basic skills to rebuild', d.basics.slice(0, 3), 'bas']);
  else {
    const g = s.goals || {};
    const nx = ['maths', 'science'].filter((x) => g[x]).map((x) => '<b>' + (x === 'maths' ? 'Maths' : 'Science') + ':</b> ' + g[x][0].slice(0, 2).join('; '));
    if (nx.length) cards.push(['🧱', 'How we will close the gaps', nx, 'bas']);
  }
  const pr = d.prio || {};
  const pl = [];
  if (pr.revise && pr.revise.length) pl.push('<b>Revise first:</b> ' + pr.revise.slice(0, 3).join('; '));
  if (pr.test && pr.test.length) pl.push('<b>Take a check test:</b> ' + pr.test.slice(0, 3).join('; '));
  if (pr.now && pr.now.length) pl.push('<b>Being taught now:</b> ' + pr.now.slice(0, 3).join('; '));
  (s.workOn || []).forEach((x) => { if (pl.length < 4) pl.push(x); });
  cards.push(['🎯', 'Priorities before the exam', pl.length ? pl : ['Keep to the school chapter plan and revise weekly.'], 'pri']);
  const al = (s.alsoNoticed || []).concat(d.noticed || []).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3);
  cards.push(['🔎', 'Also noticed in the reports', al.length ? al : ['Nothing else stands out this month.'], 'oth']);
  const n = k >= 3 ? 2 : 6;
  return '<div class="ins' + (k >= 3 ? ' tight' : k === 0 ? ' roomy' : '') + '">' + cards.slice(0, n).map(([ic, h, a, c]) => '<div class="icard ' + c + '"><h4>' + ic + ' ' + h + '</h4><ul>' + li(a) + '</ul></div>').join('') + '</div>';
}

const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Since joining: every chapter with a report, in a compact table over as many pages as it needs
function pageChaptersAll(s) {
  if (!hasCh(s) || !s.chapters.all) return [];
  const C = s.chapters;
  const col = (p) => (p >= 85 ? 'var(--green)' : p >= 60 ? 'var(--blue)' : '#f0a23b');
  const rows = [];
  for (const sub of ['Maths', 'Science']) {
    const L = C.list.filter((c) => c.subject === sub);
    if (!L.length) continue;
    rows.push({ head: sub, n: L.length });
    L.forEach((c) => rows.push({ c }));
  }
  const PER = 12;
  const pages = [];
  for (let i = 0; i < rows.length; ) {
    let n = PER;
    if (rows[i + n - 1] && rows[i + n - 1].head) n--; // a subject's heading stays with its first chapter
    pages.push(rows.slice(i, i + n));
    i += n;
  }
  const rowHtml = (r) => {
    if (r.head) return '<tr class="cah"><td colspan="5">' + (r.head === 'Maths' ? '📐 ' : '🔬 ') + r.head + ' <small>' + r.n + ' chapter' + (r.n === 1 ? '' : 's') + '</small></td></tr>';
    const c = r.c;
    const first = c.steps && c.steps.length ? c.steps[0].pct : null;
    const jr = c.steps && c.steps.length > 1 ? first + '% → ' + c.pct + '%' : c.was != null ? c.was + '% → ' + c.pct + '%' : c.pct != null ? c.pct + '%' : '—';
    const cls = c.steps && c.steps.length > 1 ? c.steps.length - 1 : 0;
    const q = c.sci ? esc(c.sci.blocks || '') : c.mastered != null ? c.mastered + ' of ' + c.taught + ' question types' : '';
    const note = [c.gaps.length ? '<span class="cag">To work on: ' + c.gaps.map(esc).join('; ') + (c.gapMore ? ' +' + c.gapMore : '') + '</span>' : '', c.missed.length ? '<span class="cam">Missed: ' + c.missed.map(esc).join('; ') + '</span>' : ''].filter(Boolean).join('<br>');
    return '<tr><td class="can"><b>' + esc(c.name) + '</b><small>' + esc(c.range) + '</small></td><td class="cap">' + (c.pct != null ? '<span class="bar" style="width:13mm"><span style="width:' + Math.max(4, c.pct) + '%;background:' + col(c.pct) + '"></span></span><b>' + c.pct + '%</b>' : '—') + '</td><td class="caj">' + jr + (cls ? '<small>' + cls + ' improvement class' + (cls === 1 ? '' : 'es') + '</small>' : '') + '</td><td class="caq">' + q + '</td><td class="cai">' + (note || '<span style="color:var(--ink-3)">Nothing open</span>') + '</td></tr>';
  };
  const sum = [
    [C.total + ' chapters', 'covered since joining'],
    C.avg != null ? [C.avg + '%', 'average chapter mastery'] : null,
    C.best ? [esc(C.best.name), 'strongest · ' + C.best.pct + '%'] : null,
    C.low ? [esc(C.low.name), 'needs most work · ' + C.low.pct + '%'] : null,
  ].filter(Boolean);
  return pages.map(
    (pg, i) => `<section class="page">
  ${head('Since joining', 'Chapters covered' + (pages.length > 1 ? ' (' + (i + 1) + ' of ' + pages.length + ')' : ''))}
  ${i === 0 ? '<div class="chsum">' + sum.map(([b, l]) => '<div><b>' + b + '</b><span>' + l + '</span></div>').join('') + '</div>' : ''}
  <table class="catab"><thead><tr><th>Chapter</th><th>Mastery</th><th>Journey</th><th>Question types</th><th>What is open</th></tr></thead><tbody>${pg.map(rowHtml).join('')}</tbody></table>
  ${i === pages.length - 1 ? '<p class="note">Every chapter that has a UPRIO chapter report, oldest first. “Journey” is the mastery at the first evaluation and now, with the improvement classes in between.</p>' : ''}
  ${foot(s)}
</section>`
  );
}
// ---------- month by month ----------
function pageMonths(s) {
  const m = s.months;
  if (!m || !m.rows || m.rows.length < 2) return '';
  const col = (p) => (p >= 85 ? 'var(--green)' : p >= 70 ? 'var(--blue)' : '#f0a23b');
  const lv = (p, a, b) => (p == null ? '' : p >= a ? 'g' : p >= b ? '' : 'w');
  const n = (v, u) => (v == null ? '—' : v + (u || ''));
  const chips = (r) => ['Maths', 'Science'].map((sub) => {
    const l = r.chapters.filter((c) => c.subject === sub);
    return l.length ? `<div class="mo-sub"><small>${sub}</small>${l.map((c) => `<span class="mo-chip">${c.name}${c.pct == null ? '' : ` <b style="color:${c.pct >= 85 ? '#087443' : c.pct >= 70 ? 'var(--blue-d)' : 'var(--amber)'}">${c.pct}%</b>`}</span>`).join('')}</div>` : '';
  }).join('');
  const covered = m.rows.filter((r) => r.chapters.length);
  return `<section class="page">
  ${head(s.period || 'Month by month', s.first + '’s journey, month by month')}
  <div class="fit">
  <div class="mo-top"><div class="mo-big"><b>${m.total.pct}%</b><span>attendance since ${m.rows[0].name}<br>${m.total.attended} of ${m.total.classes} classes</span></div><ul>${(m.story || []).map((x) => `<li>${x}</li>`).join('')}</ul></div>
  <div class="mo-card"><h4>Classes attended each month</h4><div class="mo-chart">${m.rows.map((r) => `<div class="mo-col"><div class="mo-bar"><i style="height:${Math.max(3, r.pct)}%;background:${col(r.pct)}"><b>${r.pct}%</b></i></div><strong>${r.name}</strong><small>${r.attended} of ${r.classes}</small></div>`).join('')}</div></div>
  <table class="mo-t"><thead><tr><th>Month</th><th>Attendance</th><th>On time</th><th>Focus in class</th><th>Participation</th><th>Words per class</th><th>Practice sheets</th></tr></thead><tbody>${m.rows.map((r) => `<tr><td><b>${r.name}</b><small>${r.range}</small></td><td class="${lv(r.pct, 85, 70)}">${r.pct}%</td><td class="${lv(r.onTime, 85, 70)}">${n(r.onTime, '%')}</td><td class="${lv(r.focus, 85, 70)}">${n(r.focus, '%')}</td><td class="${lv(r.part, 8, 7)}">${r.part == null ? '—' : r.part + '/10'}</td><td>${n(r.words)}</td><td class="${r.sheetsOf ? lv((100 * r.sheetsIn) / r.sheetsOf, 85, 60) : ''}">${r.sheetsOf ? r.sheetsIn + ' of ' + r.sheetsOf : '—'}</td></tr>`).join('')}</tbody></table>
  ${covered.length ? `<div class="mo-card"><h4>Chapters completed each month <small>with the mastery now</small></h4><div class="mo-cov">${covered.map((r) => `<div><strong>${r.name}</strong><div>${chips(r)}</div></div>`).join('')}</div></div>` : ''}
  <p class="note" style="margin:0">From ${s.first}’s UPRIO Monthly Learning Reports; the dates under each month are the days that report covers.${m.overlap ? ` The ${m.overlap.a} and ${m.overlap.b} reports share a few days, so those classes are counted in both.` : ''}</p>
  </div>
  ${foot(s)}
</section>`;
}

// ---------- the mistakes, up close ----------
function patternBox(s) {
  const p = s.pattern;
  if (!p) return '';
  const lead = p.easy >= p.total / 2 ? `<b>${p.easy} of the ${p.total} mistakes</b> we looked at can be fixed with care and checking; the chapter does not need to be taught again.` : `Of the ${p.total} mistakes we looked at, <b>${p.easy} can be fixed with care and checking</b>. The other ${p.total - p.easy} need the method explained again.`;
  return `<div class="pat"><p>${lead}</p><div class="pbar">${p.parts.map((x) => `<i style="flex:${x.n};background:${x.color}"></i>`).join('')}</div>
    <div class="pkey">${p.parts.map((x) => `<span><i style="background:${x.color}"></i><b>${x.n} ${x.name}</b> ${x.note}</span>`).join('')}</div></div>`;
}
function mistakeCard(m, first) {
  const ok = m.steps && m.steps.length ? `<ol>${m.steps.map((x) => `<li>${x}</li>`).join('')}</ol>` : m.right;
  return `<div class="nb${m.wide ? ' wide' : ''}"><div class="nb-h"><h5>${m.title}</h5><small>${m.from || ''}</small><span class="tag ${m.easy ? 'warn' : 'red'}">${m.tag}</span></div>
    <div class="nb-b"><div>${m.question && !m.wide ? `<p class="nb-q"><b>Question:</b> ${m.question}</p>` : ''}${m.question && m.wide ? `<p class="nb-q"><b>Question:</b> ${m.question}</p>` : ''}<div class="nb-p"><img src="${m.img}" alt=""></div></div>
    <div class="nb-t"><div class="nb-bad"><span class="nb-lb">Where it slipped</span>${m.wrote ? `${first} wrote <q>${m.wrote}</q>. ` : ''}${m.what}</div>
      <div class="nb-ok"><span class="nb-lb">The correct way</span>${ok}</div>
      ${m.tip ? `<div class="nb-tip">💡 ${m.tip}</div>` : ''}</div></div></div>`;
}
function journeyBox(s) {
  const j = s.journey;
  if (!j) return '';
  const names = (l) => l.slice(0, 3).map((x, i) => `<li${i > 1 ? ' class="lx"' : ''}>${x}</li>`).join('') + (l.length > 3 ? `<li class="lx">and ${l.length - 3} more</li>` : '');
  return `<div class="nb-box"><h4>🔁 Were earlier mistakes fixed?</h4>
    ${j.steps.slice(0, 3).map((x) => `<div class="row"><span>${x.name}</span><b>${x.pcts.join('% → ')}%</b></div>`).join('')}
    ${j.fixed.length ? `<p><b>Now clear</b> after improvement classes:</p><ul>${names(j.fixed)}</ul>` : ''}
    ${j.open.length ? `<p><b>Still being worked on:</b></p><ul>${names(j.open)}</ul>` : ''}</div>`;
}
function presentationBox(s) {
  if (!s.presentation || !s.presentation.length) return '';
  const word = { ok: 'Good', mid: 'Can improve', warn: 'Needs work' };
  return `<div class="nb-box"><h4>✍️ How the written work looks</h4>${s.presentation.map((x) => `<p><b>${x.label}</b> <span class="tag ${x.level}">${word[x.level]}</span><br>${x.note}</p>`).join('')}</div>`;
}
function practiceBox(s) {
  if (!s.practice || !s.practice.length) return '';
  return `<div class="nb-box" data-drop><h4>🏠 Try these at home <small style="font-weight:500;color:var(--ink-3)">2 to 3 minutes each, based on the mistakes above</small></h4><ol class="nb-pr">${s.practice.map((x) => `<li>${x.q}<small>Answer: ${x.a}</small></li>`).join('')}</ol></div>`;
}
function pagesNotebook(s) {
  if (!s.mistakes.length) return [page2(s)];
  const L = s.mistakes;
  const tail = `${[journeyBox(s), presentationBox(s)].filter(Boolean).length ? `<div class="nb-two">${journeyBox(s)}${presentationBox(s)}</div>` : ''}${practiceBox(s)}`;
  const page = (h, inner, note) => `<section class="page">
  ${head('From ' + s.first + '’s own notebook', h)}
  <div class="fit">${inner}${note ? `<p class="note" style="margin:0">Photos are from ${s.first}’s UPRIO evaluations, made a little brighter so they are easier to read. Red marks were added by our evaluators.</p>` : ''}</div>
  ${foot(s)}
</section>`;
  const cards = (l) => l.map((m) => mistakeCard(m, s.first)).join('');
  if (L.length <= 2) return [page('The mistakes, up close', patternBox(s) + cards(L) + tail, true)];
  // Maths comes first; the rest go with the follow-up boxes on the second page
  const n = L.length > 4 ? 3 : 2;
  return [page('The mistakes, up close', patternBox(s) + cards(L.slice(0, n)), true), page('More mistakes, and what we do next', cards(L.slice(n)) + tail)];
}
// Runs in the browser before printing: a page that is too full is made a little smaller, never cut off.
function fit() {
  for (const page of document.querySelectorAll('.page')) {
    const box = page.querySelector('.fit'), foot = page.querySelector('.foot');
    if (!box || !foot) continue;
    const over = () => box.getBoundingClientRect().bottom > foot.getBoundingClientRect().top - 6;
    const shrink = (to) => {
      box.style.zoom = 1;
      for (let z = 0.98; z >= to && over(); z -= 0.02) box.style.zoom = z;
    };
    shrink(0.9);
    if (over()) box.classList.add('small'), shrink(0.84); // smaller photos and shorter lists before smaller text
    for (const x of box.querySelectorAll('[data-drop]')) if (over()) x.remove(), shrink(0.84);
    if (over()) shrink(0.6);
  }
}

function page2(s) {
  const n = s.mistakes.length >= 5 ? 'n6' : s.mistakes.length >= 4 ? 'n4' : 'n3';
  const sj = s.subjects;
  return `<section class="page">
  ${head('From ' + s.first + '’s own notebook', 'Small mistakes we spotted')}
  ${sj ? `<div class="subjs"><div class="sbox maths"><h4>📐 Maths in short</h4><p>${sj.maths}</p></div><div class="sbox sci"><h4>🔬 Science in short</h4><p>${sj.science}</p></div></div>` : ''}
  <div class="mist ${n}">${s.mistakes
    .map(
      (m) => `<div class="mc"><div class="ph"><img src="${m.img}" alt=""></div><div class="tx">
      <h5>${m.title}<span class="tag warn">${m.tag}</span></h5>
      <div><span class="lbl">What happened</span>${m.what}</div>
      <div class="ok-ans"><span class="lbl" style="color:#087443">The correct way</span>${m.right}</div>
    </div></div>`
    )
    .join('')}</div>
  ${insights(s)}
  <p class="note">${s.mistakes.length ? `Photos are from ${s.first}’s UPRIO evaluation classes; the red marks were added by our evaluators.` : `No notebook photos were available this cycle, so this page is based on ${s.first}’s UPRIO Monthly Learning Report and evaluation results.`}</p>
  ${foot(s, 3)}
</section>`;
}

const tagCls = (t) => (/Strong/.test(t) ? 'ok' : /Polish|Building|progress/i.test(t) ? 'mid' : /Revise/.test(t) ? 'warn' : 'grey');
// Page 3, point-wise: one plan table (what we will do + target), then two short lists.
// Goals may be [text, aim] (text is split into points) or [[point, point], aim].
const toPoints = (x) =>
  Array.isArray(x)
    ? x
    : String(x)
        .split(/\.\s+(?=[A-Z“"])|;\s+|,\s+then\s+|,\s+and then\s+/)
        .map((p) => p.trim().replace(/\.$/, ''))
        .filter(Boolean)
        .map((p) => p.charAt(0).toUpperCase() + p.slice(1));
const aimText = (a) => String(a).replace(/^Aim:\s*/i, '');
const li2 = (a) => a.map((x) => `<li><b>${x.lead}</b> ${x.body}</li>`).join('');
function supportBlock(s) {
  const n = readyBlock(s) ? 3 : 2;
  const sp = s.support;
  const home = sp && sp.home && sp.home.length ? sp.home : [
    { lead: 'Practice sheets on time.', body: 'A gentle daily reminder to finish and submit each sheet.' },
    { lead: '15 minutes a day.', body: 'A short, regular slot works better than long weekend sessions.' },
    { lead: 'Encourage and appreciate.', body: `A few minutes talking about what ${s.first} learnt in class keeps motivation high.` },
  ];
  const up = sp && sp.uprio && sp.uprio.length ? sp.uprio : [];
  const upd = `<li><span>After each chapter</span>Evaluation result, shared with you.</li><li><span>Mid-${s.monthName}</span>A quick update call with ${s.tm.split(' ')[0]}.</li><li><span>Early ${s.nextMonthName}</span>Monthly Learning Report and the plan for ${s.nextMonthName}.</li>`;
  return `<div class="p3-two">
    <div>
      <h2 class="sec"><span class="n">${n}</span>Support we need from home</h2>
      <ul class="p3-list check">${li2(home)}</ul>
    </div>
    <div>
      <h2 class="sec"><span class="n">${n + 1}</span>${up.length ? 'Support from UPRIO' : 'How we will keep you updated'}</h2>
      <ul class="p3-list ${up.length ? 'check' : 'when'}">${up.length ? li2(up) : upd}</ul>
    </div>
  </div>`;
}
// every chapter of the upcoming exam, weakest first, so the plan above can be seen against it
function readyBlock(s) {
  const rows = (s.detail && s.detail.rows) || {};
  const rank = (c) => (/Revise/.test(c.tag) ? 0 : c.pct == null ? 2 : c.pct >= 85 ? 3 : 1);
  const col = (sub, icon) => {
    const l = (rows[sub] || []).slice().sort((x, y) => rank(x) - rank(y) || (x.pct || 0) - (y.pct || 0));
    if (!l.length) return '';
    const show = l.slice(0, 6);
    return `<div class="dt-col"><h3>${icon} ${sub}</h3><table class="dt dense"><tbody>${show.map((c) => `<tr><td class="dn">${c.name}</td><td class="ds">${c.pct == null ? '<span class="dash">—</span>' : `<span class="bar" style="width:12mm"><span style="width:${Math.max(4, c.pct)}%;background:${c.pct >= 90 ? 'var(--green)' : c.pct >= 75 ? 'var(--blue)' : '#f0a23b'}"></span></span><b>${c.pct}%</b>`}</td><td class="dg"><span class="tag ${tagCls(c.tag)}">${c.tag}</span></td></tr>`).join('')}</tbody></table>${l.length > 6 ? `<p class="more">and ${l.length - 6} more chapters</p>` : ''}</div>`;
  };
  const cols = col('Maths', '📐') + col('Science', '🔬');
  return cols ? `<h2 class="sec"><span class="n">2</span>${s.examLine ? 'Exam chapters, chapter by chapter' : 'Chapter by chapter'}</h2><div class="rdy">${cols}</div>` : '';
}
function page3(s) {
  const g = s.goals;
  const row = (ic, bg, t, [txt, aim]) => `<tr>
      <td class="p3-area"><span class="ic" style="background:${bg}">${ic}</span><b>${t}</b></td>
      <td><ul>${toPoints(txt).map((p) => `<li>${p}</li>`).join('')}</ul></td>
      <td class="p3-aim">${aimText(aim)}</td></tr>`;
  return `<section class="page">
  ${head('How ' + s.monthName + ' will work', 'Our plan for the month')}
  <div class="fit" style="display:block">
  ${s.exam ? `<div class="exam">📅 ${s.exam}</div>` : ''}
  <h2 class="sec" style="margin-top:0"><span class="n">1</span>Our ${s.monthName} plan for ${s.first}</h2>
  <table class="p3"><thead><tr><th style="width:30mm">Area</th><th>What we will do</th><th style="width:52mm">Target by month-end</th></tr></thead><tbody>
    ${row('📐', 'var(--blue-bg)', 'Maths', g.maths)}
    ${row('🔬', 'var(--teal-bg)', 'Science', g.science)}
    ${row('🧱', 'var(--green-bg)', 'Basics', g.basics)}
    ${row('📝', 'var(--amber-bg)', 'Habits', g.habits)}
  </tbody></table>
  <p class="p3-flow">Every chapter follows the same steps: <b>Teach</b> → <b>Practice</b> → <b>Evaluate</b> → <b>Improve</b> the gaps → <b>Elevate</b> with advanced practice.</p>
  ${readyBlock(s)}
  ${supportBlock(s)}
  <p class="note" style="margin-top:3mm"><b style="color:var(--ink-2)">Looking ahead:</b> this month builds the base for the ${s.annual}.</p>
  </div>
  ${foot(s, 4)}
</section>`;
}


// all pages in order, numbered "Page n of N"
function pagesOf(s) {
  const list = [page1(s), pageMonths(s), ...(s.chapters && s.chapters.all ? pageChaptersAll(s) : []), ...pagesNotebook(s), page3(s)].filter(Boolean);
  return list.map((p, i) => p.split('{{PG}}').join(String(i + 1)).split('{{TOT}}').join(String(list.length))).join('');
}
function html(s) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${s.name} · Learning Plan · UPRIO</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${baseCss}${extraCss}</style></head><body>${pagesOf(s)}</body></html>`;
}
module.exports = { html, logo, fit, css: baseCss + extraCss };
