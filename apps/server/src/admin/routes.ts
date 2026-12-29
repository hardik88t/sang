import { type Role, routes } from '@sang/protocol';
import { endInvite, makeInvite, makeSigninLink, openInvites } from '../auth/links.ts';
import { nameProblem, passwordProblem } from '../auth/names.ts';
import { closeSockets } from '../auth/sockets.ts';
import type { Db } from '../core/db.ts';
import { gone, refuse } from '../core/errors.ts';
import { type App, implement } from '../core/implement.ts';
import { noteDeed, readLog } from './log.ts';
import { addPerson, findPerson, listPeople, setRole, setTrusted, signOutEverywhere, type Who } from './people.ts';
import { removeAccount } from './remove.ts';
import { closeRoom, everyRoom, tellRooms } from './rooms.ts';
import { changeSettings, readSettings } from './settings.ts';
import { readSources } from './sources.ts';

// Owner: the sign-in thread. `auth: 'admin'` in the contract lets only admins in here.

export function adminRoutes(app: App) {
  const a = routes.admin;

  implement(app, a.people, ({ db, input }) => listPeople(db, input));

  implement(app, a.addPerson, async ({ db, input, viewer }) => {
    const { username, password } = input;
    const badName = nameProblem(username);
    if (badName) refuse('bad_input', badName, { field: 'username' });
    const badPassword = passwordProblem(password, username);
    if (badPassword) refuse('bad_input', badPassword, { field: 'password' });
    const made = await addPerson(db, username, password);
    if (!made) return refuse('taken', 'Someone already has that name', { field: 'username' });
    await noteDeed(db, viewer.username, 'person.add', username);
    return made;
  });

  implement(app, a.changePerson, async ({ db, input, viewer }) => {
    const who = await person(db, input.id);
    if (input.role !== undefined && input.role !== who.role) {
      if (who.id === viewer.id) refuse('not_allowed', 'You can’t change this for yourself. Another admin can');
      if (!(await setRole(db, who.id, input.role, viewer.id))) refuse('not_allowed', 'Only the admin can do this');
      await noteDeed(db, viewer.username, input.role === 'admin' ? 'person.admin' : 'person.unadmin', who.username);
    }
    if (input.trusted !== undefined) {
      await setTrusted(db, who.id, input.trusted);
      await noteDeed(db, viewer.username, input.trusted ? 'person.trust' : 'person.distrust', who.username);
    }
    return undefined;
  });

  implement(app, a.signInLink, async ({ db, input, viewer }) => {
    const who = await person(db, input.id);
    const link = await makeSigninLink(db, who.id, viewer.id, Date.now());
    if (!link)
      return refuse('not_allowed', 'An admin signs in with their password: a link that got lost would run Sang');
    await noteDeed(db, viewer.username, 'person.link', who.username);
    return link;
  });

  implement(app, a.signOutPerson, async ({ env, db, input, viewer, later }) => {
    const who = await person(db, input.id);
    await signOutEverywhere(db, who.id);
    later(closeSockets(env, who));
    await noteDeed(db, viewer.username, 'person.signOut', who.username);
    return undefined;
  });

  implement(app, a.removePerson, async ({ env, db, input, viewer }) => {
    const who = await person(db, input.id);
    if (who.id === viewer.id) refuse('not_allowed', 'Delete your own account on your own account page');
    if ((await removeAccount(env, who)) === 'last_admin') refuse('not_allowed', 'Sang needs an admin');
    await noteDeed(db, viewer.username, 'person.remove', who.username);
    return undefined;
  });

  implement(app, a.invites, async ({ db }) => ({ invites: await openInvites(db, Date.now()) }));
  implement(app, a.invite, async ({ db, viewer }) => {
    const link = await makeInvite(db, viewer.id, Date.now());
    await noteDeed(db, viewer.username, 'invite.make');
    return link;
  });
  implement(app, a.endInvite, async ({ db, input, viewer }) => {
    // Used, run out or ended already: either way it doesn't work any more.
    if (await endInvite(db, input.id)) await noteDeed(db, viewer.username, 'invite.end');
    return undefined;
  });

  implement(app, a.settings, ({ db }) => readSettings(db));
  implement(app, a.changeSettings, async ({ env, db, input, viewer, later }) => {
    const site = await changeSettings(db, input);
    await noteDeed(db, viewer.username, 'settings.change', null, JSON.stringify(input));
    later(tellRooms(env, site));
    return site;
  });

  implement(app, a.sources, ({ env, db, request, later }) => readSources(env, db, request, later));

  implement(app, a.rooms, async ({ db, viewer }) => ({ rooms: await everyRoom(db, viewer) }));
  implement(app, a.closeRoom, async ({ env, db, input, viewer }) => {
    const room = await closeRoom(env, viewer, input.id);
    if (!room) return gone('room');
    await noteDeed(db, viewer.username, 'room.close', room.owner, room.name);
    return undefined;
  });

  implement(app, a.log, ({ db, input }) => readLog(db, input.before));
}

const person = async (db: Db, id: string): Promise<Who & { role: Role }> =>
  (/^\d{1,15}$/.test(id) ? await findPerson(db, Number(id)) : null) ??
  refuse('gone', 'That account isn’t there any more');
