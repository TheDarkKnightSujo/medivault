const { Router } = require('express');
const reminders = require('../db/reminders');
const { normalizeReminder } = require('../services/reminderSchedule');

const validId = id => typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const positiveInt = value => Number.isInteger(value) && value > 0 && value <= 2147483647;
const reply = (res, status, message) => res.status(status).json({ success: false, message });

function run(action) {
  return (req, res) => action(req, res).catch(error => {
    if (error instanceof reminders.ReminderError) return reply(res, error.status, error.message);
    console.error('[Follow-up reminders]', error.code || error.name);
    return reply(res, 500, 'Could not update or load reminders. Try again.');
  });
}

function parse(input) {
  try {
    return normalizeReminder(input);
  } catch (error) {
    throw new reminders.ReminderError(400, error.message);
  }
}

function remindersRouter(hasDatabase, authorizeVault) {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    return hasDatabase() ? next() : reply(res, 503, 'Reminders require database storage.');
  });

  router.get('/device-schedule', run(async (req, res) => res.json(await reminders.notificationsForUser(req.userId))));
  router.post('/notification', run(async (req, res) => {
    const { id, revision } = req.body || {};
    if (!validId(id) || !positiveInt(revision)) return reply(res, 400, 'Invalid reminder notification.');
    return res.json(await reminders.notificationTarget(req.userId, id, revision));
  }));

  router.use(authorizeVault('read'));
  router.get('/', run(async (req, res) => {
    const list = await reminders.listReminders(req.userId, req.vault.id);
    return res.json({ reminders: list });
  }));
  router.post('/', run(async (req, res) => {
    if (!validId(req.body?.id)) return reply(res, 400, 'Invalid reminder identifier.');
    const reminder = await reminders.createReminder(req.userId, req.vault.id, req.body.id, parse(req.body));
    return res.status(201).json({ reminder });
  }));
  router.put('/:id', run(async (req, res) => {
    const { revision, action, occurrenceIndex } = req.body || {};
    if (!validId(req.params.id) || !positiveInt(revision) || !['edit', 'complete', 'cancel'].includes(action)) {
      return reply(res, 400, 'Invalid reminder update.');
    }
    if (action === 'complete' && (!Number.isInteger(occurrenceIndex) || occurrenceIndex < 0 || occurrenceIndex >= 2147483647)) {
      return reply(res, 400, 'Choose the occurrence to complete.');
    }
    const change = { type: action, occurrenceIndex, input: action === 'edit' ? parse(req.body) : undefined };
    const reminder = await reminders.changeReminder(req.userId, req.vault.id, req.params.id, revision, change);
    return res.json({ reminder });
  }));
  return router;
}

module.exports = { remindersRouter };
