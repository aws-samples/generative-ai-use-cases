import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTranslation } from 'react-i18next';
import { PiArrowDownRight, PiArrowUpRight } from 'react-icons/pi';
import { AdoptionStats } from 'generative-ai-use-cases';
import { adoptionPeriodLabel } from '../../utils/adoptionPeriodLabel';

const RETURNING_COLOR = '#1f77b4';
const NEW_COLOR = '#aec7e8';

/**
 * How many people use GenU and keep using it (the admin page's adoption
 * section): the adoption rate, the retention of the last 7 days, users per day
 * or week split into returning and new or back, and users per use case.
 */
const AdoptionSection: React.FC<{ adoption: AdoptionStats }> = ({
  adoption,
}) => {
  const { t } = useTranslation();

  const chartData = useMemo(
    () =>
      adoption.series.map((period) => ({
        label: adoptionPeriodLabel(
          period,
          adoption.granularity,
          (label, days) => t('admin.period_days', { label, days })
        ),
        returning: period.returningUsers,
        newOrBack: period.users - period.returningUsers,
      })),
    [adoption.series, adoption.granularity, t]
  );

  const rate =
    adoption.registeredUsers && adoption.registeredUsers > 0
      ? `${Math.round((adoption.activeUsers / adoption.registeredUsers) * 100)}%`
      : '—';

  const { previousUsers, retainedUsers } = adoption.retention;
  const retention =
    previousUsers > 0
      ? `${Math.round((retainedUsers / previousUsers) * 100)}%`
      : '—';

  return (
    <div className="mt-8">
      <div className="mb-2 font-semibold">{t('admin.adoption_heading')}</div>
      {/* The active users are already a card at the top of the page, so they
          are shown here only as the numerator of the rate. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border px-4 py-3">
          <div className="text-xs text-gray-500">
            {t('admin.adoption_rate')}
          </div>
          <div className="mt-1 text-2xl font-semibold">{rate}</div>
          <div className="mt-1 text-xs text-gray-500">
            {t('admin.adoption_rate_note', {
              active: adoption.activeUsers.toLocaleString(),
              registered: adoption.registeredUsers?.toLocaleString() ?? '—',
            })}
          </div>
        </div>
        <div className="rounded-lg border px-4 py-3">
          <div className="text-xs text-gray-500">
            {t('admin.retention_rate')}
          </div>
          <div className="mt-1 text-2xl font-semibold">{retention}</div>
          <div className="mt-1 text-xs text-gray-500">
            {t('admin.retention_rate_note', {
              retained: retainedUsers.toLocaleString(),
              previous: previousUsers.toLocaleString(),
            })}
          </div>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-lg bg-white p-4 shadow">
          <div className="mb-2 font-semibold">
            {adoption.granularity === 'day'
              ? t('admin.users_per_day')
              : t('admin.users_per_week')}
          </div>
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="label" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Bar
                  dataKey="returning"
                  name={t('admin.returning_users')}
                  stackId="users"
                  fill={RETURNING_COLOR}
                />
                <Bar
                  dataKey="newOrBack"
                  name={t('admin.new_or_back_users')}
                  stackId="users"
                  fill={NEW_COLOR}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 text-xs text-gray-500">
            {t('admin.returning_note')}
          </div>
        </div>

        <div className="rounded-lg bg-white p-4 shadow">
          <div className="mb-2 font-semibold">
            {t('admin.usecase_users_heading')}
          </div>
          {adoption.usecases.length === 0 ? (
            <div className="text-sm text-gray-500">
              {t('stat.no_data_available')}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-gray-500">
                  <th className="py-2">{t('admin.usecase')}</th>
                  <th className="py-2 text-right">{t('admin.users')}</th>
                  <th className="py-2 text-right">
                    {t('admin.first_to_second_half')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {adoption.usecases.map((usecase) => (
                  <tr key={usecase.usecase} className="border-b">
                    <td className="py-2">{usecase.usecase}</td>
                    <td className="py-2 text-right tabular-nums">
                      {usecase.users.toLocaleString()}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        {t('admin.half_change', {
                          first: usecase.firstHalfUsers.toLocaleString(),
                          second: usecase.secondHalfUsers.toLocaleString(),
                        })}
                        {usecase.secondHalfUsers > usecase.firstHalfUsers && (
                          <PiArrowUpRight
                            className="text-green-600"
                            aria-label={t('admin.increased')}
                          />
                        )}
                        {usecase.secondHalfUsers < usecase.firstHalfUsers && (
                          <PiArrowDownRight
                            className="text-amber-600"
                            aria-label={t('admin.decreased')}
                          />
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdoptionSection;
