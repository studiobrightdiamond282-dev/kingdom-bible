/* Privacy-first preferences for optional KINGDOM BIBLE email campaigns.
   Preference data is part of the account's RLS-protected Supabase profile JSON. */
(function () {
  'use strict';
  if (window.__kbEmailPreferences) return;
  window.__kbEmailPreferences = true;

  var MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  var FALLBACK_TIME_ZONE = 'Africa/Lagos';

  function detectedTimeZone() {
    try {
      var zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (zone) return zone;
    } catch (_) {}
    return FALLBACK_TIME_ZONE;
  }
  function validTimeZone(zone) {
    try { Intl.DateTimeFormat('en-US', { timeZone: zone }).format(new Date()); return true; }
    catch (_) { return false; }
  }
  function randomToken() {
    if (!window.crypto || typeof window.crypto.getRandomValues !== 'function') throw Error('Secure email preference links require a supported browser.');
    var bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
  }
  function monthOptions(selected) {
    return '<option value="">Choose month</option>' + MONTHS.map(function (month, index) {
      var value = index + 1;
      return '<option value="' + value + '"' + (Number(selected) === value ? ' selected' : '') + '>' + month + '</option>';
    }).join('');
  }
  function dayOptions(selected) {
    return '<option value="">Choose day</option>' + Array.from({ length: 31 }, function (_, index) {
      var value = index + 1;
      return '<option value="' + value + '"' + (Number(selected) === value ? ' selected' : '') + '>' + value + '</option>';
    }).join('');
  }
  function mountPreferences() {
    var content = document.querySelector('.settings-content');
    if (!content) return;
    var existing = content.querySelector('#kbEmailPreferences');
    if (existing) existing.remove();

    var row = document.createElement('div');
    row.className = 'setting-row';
    row.id = 'kbEmailPreferences';
    var signedIn = !!(accountState && accountState.signedIn && accountState.role !== 'admin');
    var authId = String(accountState && accountState.authId || '');
    var cloudStatus = window.KingdomCloudSync && typeof window.KingdomCloudSync.status === 'function'
      ? window.KingdomCloudSync.status() : {};
    var canManage = !!(signedIn && authId && cloudStatus.hydratedUserId === authId);
    if (!canManage) {
      var accessCopy = !accountState || !accountState.signedIn
        ? 'Sign in to manage optional birthday, celebration, and product-update emails.'
        : accountState.role === 'admin'
          ? 'Administrator accounts are not campaign recipients.'
          : 'Private account sync is still connecting. Email preferences will appear when your Supabase profile is ready.';
      var accessPill = !accountState || !accountState.signedIn ? 'Sign in required' : accountState.role === 'admin' ? 'Admin account' : 'Account sync required';
      row.innerHTML = '<div><h3>Email preferences</h3><p>' + accessCopy + '</p></div><span class="pill">' + accessPill + '</span>';
    } else {
      var saved = state.profile && state.profile.emailPreferences && typeof state.profile.emailPreferences === 'object'
        ? state.profile.emailPreferences : {};
      var celebrationOptIn = saved.celebrationOptIn === true;
      var productOptIn = saved.productUpdatesOptIn === true;
      var month = Number(saved.birthdayMonth) || '';
      var day = Number(saved.birthdayDay) || '';
      var zone = String(saved.timeZone || detectedTimeZone());
      row.innerHTML = '<div style="width:100%">' +
        '<h3>Email updates</h3>' +
        '<p>Choose what KINGDOM BIBLE may email you. Both options start off. A one-click unsubscribe is included in every campaign email.</p>' +
        '<label style="display:flex;gap:9px;align-items:flex-start;margin-top:12px;font-size:13px"><input id="kbCelebrationOptIn" type="checkbox" style="margin-top:3px"' + (celebrationOptIn ? ' checked' : '') + '> <span>Send me optional birthday, Christmas, Easter, and New Year greetings.</span></label>' +
        '<div id="kbBirthdayFields" style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 0 25px">' +
          '<label style="display:flex;flex-direction:column;gap:5px;font-size:11px;color:var(--muted)">Birthday month (optional)<select id="kbBirthdayMonth" class="reader-select">' + monthOptions(month) + '</select></label>' +
          '<label style="display:flex;flex-direction:column;gap:5px;font-size:11px;color:var(--muted)">Birthday day (optional)<select id="kbBirthdayDay" class="reader-select">' + dayOptions(day) + '</select></label>' +
          '<label style="display:flex;flex-direction:column;gap:5px;font-size:11px;color:var(--muted);min-width:190px;flex:1">Time zone for 9:00 AM emails<input id="kbEmailTimeZone" class="reader-select" type="text" list="kbEmailTimeZones" maxlength="64" value="' + String(zone).replace(/[&<>\"]/g, function (character) { return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[character]; }) + '" placeholder="e.g. Africa/Lagos"><datalist id="kbEmailTimeZones"><option value="Africa/Lagos"><option value="Europe/London"><option value="America/New_York"><option value="America/Los_Angeles"><option value="Asia/Dubai"></datalist></label>' +
        '</div>' +
        '<label style="display:flex;gap:9px;align-items:flex-start;margin-top:14px;font-size:13px"><input id="kbProductUpdatesOptIn" type="checkbox" style="margin-top:3px"' + (productOptIn ? ' checked' : '') + '> <span>Send me occasional product and feature updates.</span></label>' +
        '<p id="kbEmailPreferenceMessage" role="status" style="font-size:11px;color:var(--muted);margin:10px 0 0">Birthday is optional; only month and day are saved, never the birth year. Time-zone choice is stored with your private account preferences. Messages remain off unless you explicitly opt in.</p>' +
        '<button type="button" class="secondary-btn small-btn" id="kbSaveEmailPreferences" style="margin-top:10px">Save email preferences</button>' +
      '</div>';
    }

    var clearRow = content.querySelector('#clearData')?.closest('.setting-row');
    if (clearRow) content.insertBefore(row, clearRow);
    else content.appendChild(row);
    if (!canManage) return;

    var celebration = row.querySelector('#kbCelebrationOptIn');
    var birthdayFields = row.querySelector('#kbBirthdayFields');
    var monthSelect = row.querySelector('#kbBirthdayMonth');
    var daySelect = row.querySelector('#kbBirthdayDay');
    var timeZoneInput = row.querySelector('#kbEmailTimeZone');
    var product = row.querySelector('#kbProductUpdatesOptIn');
    var saveButton = row.querySelector('#kbSaveEmailPreferences');
    var message = row.querySelector('#kbEmailPreferenceMessage');
    function deliveryEnabled() {
      try { return window.KingdomPremium?.config?.()?.emailCampaignsEnabled === true; }
      catch (_) { return false; }
    }
    function updateBirthdayFields() {
      var emailOptIn = celebration.checked || product.checked;
      birthdayFields.style.opacity = emailOptIn ? '1' : '.55';
      monthSelect.disabled = !celebration.checked;
      daySelect.disabled = !celebration.checked;
      timeZoneInput.disabled = !emailOptIn;
    }
    celebration.addEventListener('change', updateBirthdayFields);
    product.addEventListener('change', updateBirthdayFields);
    updateBirthdayFields();

    saveButton.onclick = function () {
      var m = Number(monthSelect.value) || 0;
      var d = Number(daySelect.value) || 0;
      var selectedZone = String(timeZoneInput.value || '').trim();
      if (celebration.checked && (!!m !== !!d)) {
        message.textContent = 'Choose both a birthday month and day, or leave both blank.';
        message.style.color = 'var(--danger,#b42318)';
        return;
      }
      if (celebration.checked && m && d) {
        var maximumDay = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
        if (!maximumDay || d > maximumDay) {
          message.textContent = 'That day does not exist in the selected month.';
          message.style.color = 'var(--danger,#b42318)';
          return;
        }
      }
      if ((celebration.checked || product.checked) && !validTimeZone(selectedZone)) {
        message.textContent = 'Enter a valid IANA time zone, such as Africa/Lagos.';
        message.style.color = 'var(--danger,#b42318)';
        return;
      }

      var prefs = state.profile.emailPreferences && typeof state.profile.emailPreferences === 'object'
        ? Object.assign({}, state.profile.emailPreferences) : {};
      try {
        if (celebration.checked && !prefs.celebrationUnsubscribeToken) prefs.celebrationUnsubscribeToken = randomToken();
        if (product.checked && !prefs.productUpdatesUnsubscribeToken) prefs.productUpdatesUnsubscribeToken = randomToken();
      } catch (error) {
        message.textContent = error.message || 'Could not create secure unsubscribe links.';
        message.style.color = 'var(--danger,#b42318)';
        return;
      }
      prefs.celebrationOptIn = !!celebration.checked;
      prefs.productUpdatesOptIn = !!product.checked;
      prefs.consentUpdatedAt = new Date().toISOString();
      if (celebration.checked) {
        if (m && d) { prefs.birthdayMonth = m; prefs.birthdayDay = d; }
        else { delete prefs.birthdayMonth; delete prefs.birthdayDay; }
      } else {
        delete prefs.birthdayMonth;
        delete prefs.birthdayDay;
        delete prefs.celebrationUnsubscribeToken;
      }
      if (celebration.checked || product.checked) prefs.timeZone = selectedZone;
      else delete prefs.timeZone;
      if (!product.checked) delete prefs.productUpdatesUnsubscribeToken;
      state.profile.emailPreferences = prefs;
      save();
      var sync = window.KingdomCloudSync && typeof window.KingdomCloudSync.status === 'function'
        ? window.KingdomCloudSync.status() : {};
      var savedCopy = sync.hasPending
        ? 'Preferences saved on this device and queued to sync with your private account.'
        : 'Preferences saved to your private account.';
      message.textContent = deliveryEnabled()
        ? savedCopy + ' You can change or unsubscribe from these categories here at any time.'
        : savedCopy + ' Email delivery is not enabled yet, so no campaign messages will be sent until KINGDOM BIBLE activates it.';
      message.style.color = 'var(--muted)';
      if (typeof toast === 'function') toast('Email preferences saved', 'success');
    };
  }

  if (typeof renderProfile === 'function') {
    var originalRenderProfile = renderProfile;
    renderProfile = function () {
      var result = originalRenderProfile.apply(this, arguments);
      try { mountPreferences(); } catch (error) { console.warn('Email preferences could not render.', error); }
      return result;
    };
  }
  window.addEventListener('kingdom-cloud-sync', function () {
    var content = document.querySelector('.settings-content');
    var existing = content && content.querySelector('#kbEmailPreferences');
    if (!existing || existing.querySelector('#kbSaveEmailPreferences')) return;
    var authId = String(accountState && accountState.authId || '');
    var sync = window.KingdomCloudSync && typeof window.KingdomCloudSync.status === 'function'
      ? window.KingdomCloudSync.status() : {};
    if (authId && sync.hydratedUserId === authId) {
      try { mountPreferences(); } catch (error) { console.warn('Email preferences could not render.', error); }
    }
  });
})();
