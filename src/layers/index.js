// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=45';
import {planes} from './planes.js?v=45';
import {alerts} from './alerts.js?v=45';
import {iss} from './iss.js?v=45';
import {outages} from './outages.js?v=45';

export const layers = [quakes, planes, alerts, iss, outages];
