'use strict';

const CAMPAIGN_TEMPLATES = {
  birthday: {
    subject: 'A birthday blessing from KINGDOM BIBLE',
    heading: 'Happy birthday!',
    body: 'May your new year of life be filled with wisdom, hope, and the peace of God. We are grateful to have you in the KINGDOM BIBLE community.'
  },
  christmas: {
    subject: 'Christmas greetings from KINGDOM BIBLE',
    heading: 'Merry Christmas',
    body: 'May this Christmas season bring you peace, hope, and joy as you reflect on the birth of Jesus Christ.'
  },
  easter: {
    subject: 'Easter greetings from KINGDOM BIBLE',
    heading: 'He is risen',
    body: 'Wishing you a hope-filled Easter as we remember the resurrection of Jesus Christ.'
  },
  'new-year': {
    subject: 'A new-year blessing from KINGDOM BIBLE',
    heading: 'Happy New Year',
    body: 'May the year ahead bring you fresh encouragement, wisdom, and joy in your reading and study of Scripture.'
  }
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}
function isLeapYear(year) { return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0); }
function easterSunday(year) {
  /* Meeus/Jones/Butcher Gregorian computus. */
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}
function localClock(value, timeZone) {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
}
function validTimeZone(value) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; } catch { return false; }
}
/* Cron runs every five minutes; requiring the exact local hour prevents an
   hourly UTC job from sending late or skipping fractional-offset time zones. */
function dueCelebrations(preferences, now = new Date()) {
  const prefs = preferences && typeof preferences === 'object' ? preferences : {};
  if (prefs.celebrationOptIn !== true || !validTimeZone(String(prefs.timeZone || ''))) return [];
  const local = localClock(now, String(prefs.timeZone));
  if (!local.year || local.hour !== 9) return [];
  const birthdayMonth = Number(prefs.birthdayMonth), birthdayDay = Number(prefs.birthdayDay);
  const birthdayMatches = birthdayMonth === local.month && birthdayDay === local.day
    || birthdayMonth === 2 && birthdayDay === 29 && !isLeapYear(local.year) && local.month === 2 && local.day === 28;
  const due = [];
  const add = (kind, key) => due.push({ kind, category: 'celebration', campaignKey: key });
  if (birthdayMatches) add('birthday', `birthday:${local.year}`);
  if (local.month === 12 && local.day === 25) add('christmas', `christmas:${local.year}`);
  if (local.month === 1 && local.day === 1) add('new-year', `new-year:${local.year}`);
  const easter = easterSunday(local.year);
  if (local.month === easter.month && local.day === easter.day) add('easter', `easter:${local.year}`);
  return due;
}
function dueProductUpdate(preferences, scheduledAt, now = new Date()) {
  const prefs = preferences && typeof preferences === 'object' ? preferences : {};
  const zone = String(prefs.timeZone || '');
  const scheduled = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
  const current = now instanceof Date ? now : new Date(now);
  if (prefs.productUpdatesOptIn !== true || !validTimeZone(zone)
      || !Number.isFinite(scheduled.getTime()) || !Number.isFinite(current.getTime())
      || current.getTime() < scheduled.getTime()) return false;
  return localClock(current, zone).hour === 9;
}
function campaignEmail({ kind, name, unsubscribeUrl, logoUrl, appUrl }) {
  const template = CAMPAIGN_TEMPLATES[kind];
  if (!template) throw new Error('Unsupported email campaign type');
  const safeName = escapeHtml(String(name || 'Reader').trim().slice(0, 80));
  const safeUnsubscribe = escapeHtml(unsubscribeUrl);
  const text = `Hello ${String(name || 'Reader').trim()},\n\n${template.heading}\n\n${template.body}\n\nRead and study with KINGDOM BIBLE: ${appUrl}\n\nTo stop these celebration emails, unsubscribe here: ${unsubscribeUrl}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6fa;font-family:Arial,sans-serif;color:#13213a"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f6fa;padding:28px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e5eaf2;border-radius:16px"><tr><td style="padding:32px;text-align:center"><img src="${escapeHtml(logoUrl)}" width="72" height="72" alt="KINGDOM BIBLE" style="display:block;margin:0 auto 14px;border-radius:14px"><div style="font-size:13px;font-weight:bold;letter-spacing:2px;color:#9a7411">KINGDOM BIBLE</div><h1 style="font-size:27px;margin:20px 0 12px">${template.heading}</h1><p style="font-size:14px;color:#68758a">Hello ${safeName},</p><p style="font-size:16px;line-height:1.7;margin:0 0 24px">${template.body}</p><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:13px 22px;border-radius:9px;background:#a77e12;color:#fff;text-decoration:none;font-weight:bold">Open KINGDOM BIBLE</a><p style="font-size:11px;line-height:1.6;color:#68758a;margin:26px 0 0">KINGDOM BIBLE · Read. Study. Understand. Live the Word.</p><p style="font-size:11px;margin:10px 0 0"><a href="${safeUnsubscribe}" style="color:#68758a">Unsubscribe from celebration emails</a></p></td></tr></table></td></tr></table></body></html>`;
  return { subject: template.subject, text, html };
}
function productUpdateEmail({ subject, message, name, unsubscribeUrl, logoUrl, appUrl }) {
  const safeName = escapeHtml(String(name || 'Reader').trim().slice(0, 80));
  const safeMessage = escapeHtml(message).replace(/\r?\n/g, '<br>');
  const safeUnsubscribe = escapeHtml(unsubscribeUrl);
  const text = `Hello ${String(name || 'Reader').trim()},\n\n${String(message || '').trim()}\n\nOpen KINGDOM BIBLE: ${appUrl}\n\nTo stop product and feature emails, unsubscribe here: ${unsubscribeUrl}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6fa;font-family:Arial,sans-serif;color:#13213a"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f6fa;padding:28px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e5eaf2;border-radius:16px"><tr><td style="padding:32px;text-align:center"><img src="${escapeHtml(logoUrl)}" width="72" height="72" alt="KINGDOM BIBLE" style="display:block;margin:0 auto 14px;border-radius:14px"><div style="font-size:13px;font-weight:bold;letter-spacing:2px;color:#9a7411">KINGDOM BIBLE</div><h1 style="font-size:25px;margin:20px 0 12px">${escapeHtml(subject)}</h1><p style="font-size:14px;color:#68758a">Hello ${safeName},</p><p style="font-size:15px;line-height:1.8;text-align:left;margin:0 0 24px">${safeMessage}</p><a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:13px 22px;border-radius:9px;background:#a77e12;color:#fff;text-decoration:none;font-weight:bold">Open KINGDOM BIBLE</a><p style="font-size:11px;line-height:1.6;color:#68758a;margin:26px 0 0">KINGDOM BIBLE · Read. Study. Understand. Live the Word.</p><p style="font-size:11px;margin:10px 0 0"><a href="${safeUnsubscribe}" style="color:#68758a">Unsubscribe from product and feature emails</a></p></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

module.exports = { CAMPAIGN_TEMPLATES, campaignEmail, dueCelebrations, dueProductUpdate, easterSunday, localClock, productUpdateEmail, validTimeZone };
