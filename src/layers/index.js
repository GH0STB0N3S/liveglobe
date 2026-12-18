// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=65';
import {alerts} from './alerts.js?v=65';
import {iss} from './iss.js?v=65';
import {outages} from './outages.js?v=65';

export const layers = [quakes, alerts, iss, outages];
