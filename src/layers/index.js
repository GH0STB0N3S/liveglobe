// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=66';
import {alerts} from './alerts.js?v=66';
import {iss} from './iss.js?v=66';
import {outages} from './outages.js?v=66';

export const layers = [quakes, alerts, iss, outages];
