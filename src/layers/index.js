// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=64';
import {alerts} from './alerts.js?v=64';
import {iss} from './iss.js?v=64';
import {outages} from './outages.js?v=64';

export const layers = [quakes, alerts, iss, outages];
