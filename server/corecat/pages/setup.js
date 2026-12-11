// The first account (an admin), on a server with none yet
import { $, api, say, t, reveal } from './pages.js';

// (the page shows in its fonts, if they come soon: nothing shifts after)
await reveal();
await main();

async function main() {
  $('#username').focus();
  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#username').value.trim(), password = $('#password').value;
    if (password !== $('#again').value) return say($('#msg'), t('mismatch'), 'error');
    $('#go').disabled = true;
    try {
      await api('setup', { method: 'POST', body: { username, password, name: $('#name').value } });
      location.replace('/admin');
    } catch (err) {
      say($('#msg'), err.message, 'error');
      $('#go').disabled = false;
    }
  });
}
