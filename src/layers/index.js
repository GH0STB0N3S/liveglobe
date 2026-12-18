// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=80';
import {alerts} from './alerts.js?v=80';
import {iss} from './iss.js?v=80';
import {outages} from './outages.js?v=80';

export const layers = [quakes, alerts, iss, outages];
