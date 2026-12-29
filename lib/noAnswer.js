// Did anybody pick up? The phone company answers "ANSWER" also when a machine takes the call (voicemail, "switched off",
// "on another call"), so Lighthouse lists such a call as connected. Its own summary of the call says what really happened.
const MACHINE = /voice ?mail|automated|(?:has been|was|being|is|and) (?:\w+ )?forwarded|switched off|leave a (?:message|recording)|on another call|did not (?:answer|pick)|failed connection|disconnected line/i;
// words that only fit when two people spoke
const SPOKE = /brief (?:exchange|conversation between)|fragmented|finally answers|call(?:ed|s) to (?:request|inquire|discuss|ask|confirm|follow)|left a message detailing|(?:customer|caller|parent|student|mother|father)\b[^.]{0,60}?\b(?:responds|responded|expressed|explain\w*|then attempts to explain|agree[sd]|acknowledges (?:this|the) (?:message|interruption)|immediately stated|requested|asked|states|stated|confirm\w*|inquired)\b/i;
const NOBODY = /no (?:\w+[ ,]+){0,3}(?:conversation|interaction|dialogue)|(?:does|did) not (?:contain|progress|involve)/i;
// picked up perhaps, but only the TM was heard
const SILENT = /(?:customer|parent|recipient|other party)[^.]{0,30} (?:does|did) not (?:respond|reply|speak)|consists solely of (?:these |the )?(?:initial )?greetings/i;
const SHORT = 30; // seconds
// call: { seconds, summary } of a call Lighthouse marked as connected
function noAnswer({ seconds, summary }) {
  const t = String(summary || '').trim();
  if (!t) return (seconds || 0) < SHORT; // nothing was said that could be written down
  if ((seconds || 0) < 60 && SILENT.test(t)) return true;
  if (!MACHINE.test(t)) return false;
  const spoke = t.replace(/[^.]*\b(?:automated|machine|system)\b[^.]*\./gi, (s) => (/customer|parent|student/i.test(s) && !/inform|indicat|prompt|instruct|initiated|announc|stat/i.test(s) ? s : '')); // what the machine "states" is not talk
  if (SPOKE.test(spoke)) return false;
  return NOBODY.test(t) || /forwarded|voice ?mail|unavailable|not available|switched[ -]off|busy|another call|did not (?:answer|pick)/i.test(t);
}
module.exports = { noAnswer };
