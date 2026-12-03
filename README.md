# Worksheet Forge

**Find a question pupils can answer by spotting a cue, and catch a wrong answer key before it is used.** Choose a Word worksheet in the browser. Each finding names the question, shows the evidence and suggests a specific edit.

## Try it

Open the [live checker](https://bijit-create.github.io/worksheet-forge/) in a recent Chrome or Edge browser and choose [algebra-sample.docx](algebra-sample.docx) or one of your own worksheets. To run locally, open [index.html](index.html) from a downloaded copy of the repository. The sample contains three questions that share the same answer giveaway, one planted answer-key error, and one explanation question that needs subject review. The worksheet stays in the browser. The app needs no account or server.

Use editable Word text. Put a number or ID such as **B1.** before each prompt, label choice lines **A.**, **B.**, and so on, and put the numbered answers under **Answer Key** in the same document. The reader handles ordinary paragraphs, basic decimal lists, and simple rows with the question ID in the first table cell.

## Screenshots

The sample report shows three answer giveaways, one wrong key, and a question that needs teacher review.

![Worksheet Forge sample report showing a wrong algebra key and three answer giveaways](screenshots/sample-report.png)

![Worksheet Forge upload screen with a Word file picker and a sample worksheet download](screenshots/upload-screen.png)

## What the report checks

- **Wrong keys.** It computes supported integer arithmetic and single-variable polynomial expressions exactly. It accepts equivalent coefficient orderings. For choice questions it compares the keyed choice with the computed answer.
- **Answer giveaways.** It finds explicit answer labels in the learner section and reproduces a specific cue across a run of at least three choice items. If selecting the sole three-term option containing a minus sign always works, it shows the selected choice on each affected question.
- **Coverage.** It counts recognized questions and identifies keys that need review. Word problems, diagrams, complex equations, and unsupported notation need a subject reviewer. The current rules cover a small, explicit set of defects.

Run the checker regression tests from this folder.

    node --test checker.test.js

## Teacher pilot

Try the sample, then check one Word maths worksheet you already use. Note a finding you agreed with, a finding you would reject, and anything the checker missed. Tell the person who invited you whether you would use it before printing another worksheet.

For a reproducible bug, [open a GitHub issue](https://github.com/bijit-create/worksheet-forge/issues/new) with an anonymized question and its expected answer. Keep student work and full worksheets private.
