// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=50';
import {alerts} from './alerts.js?v=50';
import {iss} from './iss.js?v=50';
import {outages} from './outages.js?v=50';

export const layers = [quakes, alerts, iss, outages];
