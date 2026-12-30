// Pretend to-dos for Settings.
let count = 0
const item = (text, repo = 'me/harbor', more = {}) => ({ id: `example-${++count}`, text, repo, done: false, ...more })
const by = { session: 'Fix the tide table' }
const repository = { host: 'github.com', name: 'me/harbor', branch: 'main' }

nox.example({
  'A few': {
    repository,
    kept: [
      item('Check whether the export still runs at night'),
      item('Try the installer again on a PC without WSL'),
      item('Measure the start after a reboot\nOpen a terminal\nsystemd-analyze'),
      item('The map test fails now and then: look at the zoom first', 'me/harbor', { by }),
      item('Ask Ida which tide table she uses', 'me/harbor-docs'),
      item('Renew the domain', null),
      item('Rename the berth layer', 'me/harbor', { done: true }),
      item('Send Jonas the new icons', null, { done: true }),
    ],
  },
  Empty: { repository },
})
