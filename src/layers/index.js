// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=43';
import {planes} from './planes.js?v=43';
import {alerts} from './alerts.js?v=43';
import {iss} from './iss.js?v=43';
import {outages} from './outages.js?v=43';

export const layers = [quakes, planes, alerts, iss, outages];
