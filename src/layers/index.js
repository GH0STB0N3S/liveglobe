// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=25';
import {planes} from './planes.js?v=25';
import {alerts} from './alerts.js?v=25';
import {iss} from './iss.js?v=25';
import {outages} from './outages.js?v=25';

export const layers = [quakes, planes, alerts, iss, outages];
