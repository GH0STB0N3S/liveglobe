// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=86';
import {alerts} from './alerts.js?v=86';
import {iss} from './iss.js?v=86';
import {outages} from './outages.js?v=86';

export const layers = [quakes, alerts, iss, outages];
