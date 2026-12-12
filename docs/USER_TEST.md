# Try Preflight (about 25 minutes)

Preflight turns a past incident into an automatic check on pull requests, so the same mistake can't ship twice.

We are testing the app, not you. Think out loud. There are no wrong answers, and "I don't get this" is the most useful thing you can say.

## What you need

From the person running the session:

- a link to the Jira test site, and a login;
- a link to the `payments-service` repository on Bitbucket.

Everything on the test site is fictional ("Acme Pay").

## Your tasks

Try each one on your own. If you are stuck for two minutes, ask.

**1. Find the lesson.** Your team once charged customers twice. In Jira, open **Apps → Preflight rules** and find what Preflight learned from it.
- What does the rule check? Why does it exist? Who owns it?

**2. Make it apply.** If you agree with the rule, approve it.

**3. Try to ship a mistake.** In Bitbucket, open a pull request from `feature/simplify-retry` into `main`. Look for the **Preflight** card on the pull request.
- Would you merge this? What exactly is wrong, and where?
- Where did the rule come from?

**4. Ship it properly.** Open a pull request from `feature/backoff` into `main`.
- What changed on the Preflight card?

**5. Look back.** Has Preflight caught anything so far? Find out.

## Four questions for you

1. What confused you?
2. Would this have stopped a real incident you remember? What kind?
3. Would you turn it on for your own repository? If not, what is missing?
4. May we quote you? (No / Yes, without my name / Yes, with my name and role)

Please don't put real company names, customers or incident details in your answers.

## For the person running the session

Set up the site first and take notes using [TESTER_KIT.md](TESTER_KIT.md).
