// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=78';
import {alerts} from './alerts.js?v=78';
import {iss} from './iss.js?v=78';
import {outages} from './outages.js?v=78';

export const layers = [quakes, alerts, iss, outages];
