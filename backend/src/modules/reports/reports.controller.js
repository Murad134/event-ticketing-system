import { sendSuccess } from '../../utils/response.js';
import { getEventSummaryReport } from './reports.service.js';

export async function getEventSummaryReportHandler(req, res, next) {
  try {
    const report = await getEventSummaryReport(req.params.id, req.user);
    return sendSuccess(res, {
      message: 'Event sales and earnings report fetched successfully',
      data: report,
    });
  } catch (err) {
    return next(err);
  }
}
