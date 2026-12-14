// Synthetic support tickets with repeated issues. No real customer data.

const ISSUES = [
  ["billing", "Invoice shows tax twice", "My invoice lists the tax line two times and the total is too high.", "Remove the duplicate tax line and regenerate the invoice PDF."],
  ["billing", "Card declined but charged", "My card was declined on screen but my bank shows a charge.", "Check the payment gateway status; void the pending authorization if the order failed."],
  ["billing", "Cannot download receipt", "The download receipt button does nothing on the billing page.", "Receipts are generated overnight; use the email receipt link until then."],
  ["login", "Reset email never arrives", "I asked for a password reset email and it never arrives.", "Check spam, then resend from the admin console after confirming the address."],
  ["login", "Two factor code rejected", "My two factor code is always rejected as invalid.", "The phone clock is out of sync; enable automatic time and retry."],
  ["login", "Account locked after attempts", "My account is locked after too many login attempts.", "Unlock after identity check; lock clears automatically after 30 minutes."],
  ["sync", "Sync stuck at 99 percent", "Folder sync is stuck at 99 percent since yesterday.", "Pause sync, clear the local cache folder, and resume."],
  ["sync", "Duplicate files after sync", "Sync created duplicate files with a laptop name suffix.", "Resolve the conflict copies and update the desktop app to the latest version."],
  ["sync", "Files missing on second device", "Files uploaded on my laptop are missing on my second device.", "Check selective sync settings; the folder may be excluded on that device."],
  ["mobile", "App crashes on launch", "The mobile app crashes on launch after the update.", "Clear app storage or reinstall; fixed in the next patch release."],
  ["mobile", "Push notifications delayed", "Push notifications arrive hours late on my phone.", "Disable battery optimization for the app in phone settings."],
  ["mobile", "Offline mode not saving", "Offline mode edits are not saving when I reconnect.", "Keep the app open until the sync icon finishes after reconnecting."],
];

const VARIANTS = [
  (s, b) => [s, b],
  (s, b) => ["Help: " + s.toLowerCase(), "Hi team, " + b + " Thanks."],
  (s, b) => [s + " again", b + " It happened again today."],
  (s, b) => ["Question about " + s.toLowerCase(), "Hello, " + b + " Please advise."],
];

/** Deterministic ticket set: each issue appears repeats times, worded differently. */
export function buildTickets({ repeats = 3 } = {}) {
  const tickets = [];
  for (let r = 0; r < repeats; r++) {
    ISSUES.forEach((issue, i) => {
      const [subject, body] = VARIANTS[r % VARIANTS.length](issue[1], issue[2]);
      tickets.push({ id: "T" + String(tickets.length + 1).padStart(3, "0"), issueKey: "I" + String(i + 1).padStart(2, "0"), area: issue[0], subject, body, occurrence: r + 1 });
    });
  }
  return tickets;
}

export function solverFor() {
  const byKey = new Map(ISSUES.map((x, i) => ["I" + String(i + 1).padStart(2, "0"), x]));
  return (ticket) => {
    const issue = byKey.get(ticket.issueKey);
    const docs = "runbook search result ".repeat(60); // documents the specialist reads when solving from scratch
    return { fix: issue[3], tokensUsed: 900 + docs.length / 4, correct: true };
  };
}

export const KNOWLEDGE = ISSUES.map((x, i) => ({ title: x[1], text: x[2] + " " + x[3], issueKey: "I" + String(i + 1).padStart(2, "0") }));
