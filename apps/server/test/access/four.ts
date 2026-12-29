import { type Route, routes, type Visibility } from '@sang/protocol';
import { Visitor } from '../helpers.ts';
import { driveLink, Internet } from '../internet.ts';

const { library, playlists } = routes;

/** Ann, who has things, and the three others there can be: ben opened her links while they worked, cat never did, dan is the admin. */
export interface Four {
  net: Internet;
  ann: Visitor;
  people: Record<'owner' | 'opened' | 'stranger' | 'admin', Visitor>;
}
export async function four(): Promise<Four> {
  const net = new Internet();
  for (const name of ['one', 'two']) net.files.set(name, 5000);
  net.folders.set('show', ['a', 'b']);
  const ann = await new Visitor().signIn('ann');
  const people = {
    owner: ann,
    opened: await new Visitor().signIn('ben'),
    stranger: await new Visitor().signIn('cat'),
    admin: await new Visitor().signIn('dan', 'admin'),
  };
  return { net, ann, people };
}

export const status = async <R extends Route>(who: Visitor, route: R, input: Parameters<Visitor['raw']>[1]) =>
  (await who.raw(route, input as never)).status;

/** A playlist of Ann's with one film in it. Ben opened its link before it got this level. */
export async function ownPlaylist({ owner, opened }: Four['people'], level: Visibility) {
  const key = (await owner.call(library.add, { links: [driveLink('one')] })).videos[0]?.key ?? '';
  const { id, share } = await owner.call(playlists.create, { name: 'Own', visibility: 'unlisted', keys: [key] });
  await opened.call(library.open, { share: share ?? '' });
  await owner.call(playlists.change, { id, visibility: level });
  return { id, key, share: share ?? '' };
}
