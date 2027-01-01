/** The maps, in the order the menu shows them. Each is composed in its own file from places.ts. */
import type { MapDef } from './mapgen';
import { costabrisa } from './maps/costabrisa';
import { pinecrest } from './maps/pinecrest';
import { portcalder } from './maps/portcalder';
import { proving } from './maps/proving';
import { redmesa } from './maps/redmesa';
import { skarvik } from './maps/skarvik';

export const MAPS: MapDef[] = [proving, pinecrest, redmesa, portcalder, costabrisa, skarvik];
