// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=26';
import {planes} from './planes.js?v=26';
import {alerts} from './alerts.js?v=26';
import {iss} from './iss.js?v=26';
import {outages} from './outages.js?v=26';

export const layers = [quakes, planes, alerts, iss, outages];
