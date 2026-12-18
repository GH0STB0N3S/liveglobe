// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=71';
import {alerts} from './alerts.js?v=71';
import {iss} from './iss.js?v=71';
import {outages} from './outages.js?v=71';

export const layers = [quakes, alerts, iss, outages];
