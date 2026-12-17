// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=9';
import {planes} from './planes.js?v=9';
import {alerts} from './alerts.js?v=9';
import {iss} from './iss.js?v=9';
import {outages} from './outages.js?v=9';

export const layers = [quakes, planes, alerts, iss, outages];
