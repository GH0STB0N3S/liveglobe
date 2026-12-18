// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=83';
import {alerts} from './alerts.js?v=83';
import {iss} from './iss.js?v=83';
import {outages} from './outages.js?v=83';

export const layers = [quakes, alerts, iss, outages];
