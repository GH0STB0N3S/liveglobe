// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=24';
import {planes} from './planes.js?v=24';
import {alerts} from './alerts.js?v=24';
import {iss} from './iss.js?v=24';
import {outages} from './outages.js?v=24';

export const layers = [quakes, planes, alerts, iss, outages];
